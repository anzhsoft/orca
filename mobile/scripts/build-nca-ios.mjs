#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import {
  closeSync,
  constants,
  openSync,
  readFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { configureApp, copySources, stripPush } from './nca-ios/prepare.mjs'

const help = `Build a standalone NCA iPhone app from a Git checkout on macOS.

  node mobile/scripts/build-nca-ios.mjs --team TEAM_ID [options]

  --team ID             Apple development team (or NCA_IOS_TEAM)
  --bundle-id ID        Custom reverse DNS identifier (defaults to a team-specific ID)
  --icon PATH           Local ICNS or square PNG (defaults to the installed NCA.app icon)
  --device UDID         Target a specific iPhone (see xcrun devicectl list devices)
  --register-device     Ask Apple to register --device and update signing profiles
  --install             Install on --device after building
  --output FILE         IPA path (default mobile/dist/NCA.ipa)
  --keep-build          Keep the private temporary project for troubleshooting
  --help                Show this help

Without --register-device the build uses local signing assets. Device registration
can consume a development device slot. The script never uploads the IPA.`

const { values: options } = parseArgs({
  options: {
    team: { type: 'string' },
    'bundle-id': { type: 'string' },
    icon: { type: 'string' },
    device: { type: 'string' },
    'register-device': { type: 'boolean' },
    install: { type: 'boolean' },
    output: { type: 'string' },
    'keep-build': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' }
  }
})
if (options.help) {
  console.log(help)
  process.exit(0)
}

function check(valid, message) {
  if (!valid) {
    throw new Error(message)
  }
}
const team = options.team || process.env.NCA_IOS_TEAM
const id = options['bundle-id'] ?? `dev.orca-nca.t${team?.toLowerCase()}`
const output = options.output
  ? resolve(options.output)
  : resolve(import.meta.dirname, '../dist/NCA.ipa')
const device = options.device
const register = options['register-device']
const env = {
  ...process.env,
  CI: '1',
  EXPO_NO_DOTENV: '1',
  EXPO_NO_TELEMETRY: '1',
  EXPO_PUBLIC_ORCA_NCA_IOS: '1',
  ORCA_PNPM_GLOBAL_VIRTUAL_STORE: '0',
  COCOAPODS_DISABLE_STATS: 'true'
}

function run(program, args, cwd, quiet = false) {
  return execFileSync(program, args, {
    cwd,
    env,
    stdio: quiet ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8'
  })
}

function validate() {
  check(process.platform === 'darwin', 'Requires macOS and Xcode.')
  check(Number(process.versions.node.split('.')[0]) >= 24, 'Use Node.js 24 or later.')
  check(/^[A-Z0-9]{10}$/.test(team ?? ''), 'Supply --team with your 10-character Apple Team ID.')
  check(
    /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(id) && id.toLowerCase() !== 'com.stably.orca.mobile',
    'Choose a unique bundle ID different from Orca.'
  )
  check(
    !device || /^(?:[a-f0-9]{8}-[a-f0-9]{16}|[a-f0-9]{40})$/i.test(device),
    'Use the iPhone UDID from xcrun devicectl list devices.'
  )
  check(
    !(register || options.install) || device,
    'Pass --device UDID for registration or installation.'
  )
  check(
    output.endsWith('.ipa') && !existsSync(output),
    'Choose an unused --output path ending in .ipa.'
  )
  for (const command of ['xcodebuild', 'pnpm', 'pod']) {
    run(command, [command === 'xcodebuild' ? '-version' : '--version'], process.cwd())
  }
  if (device) {
    const detail = JSON.parse(
      run(
        'xcrun',
        [
          'devicectl',
          'device',
          'info',
          'details',
          '--device',
          device,
          '--json-output',
          '-',
          '--quiet'
        ],
        process.cwd(),
        true
      )
    ).result
    check(
      detail.hardwareProperties.udid === device &&
        detail.hardwareProperties.productType.startsWith('iPhone'),
      'Connect the selected iPhone.'
    )
    check(
      detail.deviceProperties.developerModeStatus === 'enabled',
      'Enable Developer Mode on the iPhone, restart it and unlock it.'
    )
  }
}

function runXcode(args, ios) {
  const log = join(dirname(ios), 'xcodebuild.log')
  for (let attempt = 0; attempt < 2; attempt++) {
    const fd = openSync(log, 'w')
    try {
      const command =
        attempt === 0 ? args : args.filter((arg) => !arg.startsWith('-allowProvisioning'))
      execFileSync('xcodebuild', command, { cwd: ios, env, stdio: ['ignore', fd, fd] })
      return
    } catch (error) {
      const text = readFileSync(log, 'utf8')
      // Expo's Swift macro scanner has a five-second deadline on a cold build.
      if (attempt === 0 && text.includes('ExpoModulesMacros scan-modules` timed out')) {
        console.warn('Expo module discovery timed out. Retrying once with the same build cache.')
        continue
      }
      console.error(
        text
          .split('\n')
          .filter((line) => line.includes('error:'))
          .slice(-12)
          .join('\n')
      )
      console.error(text.slice(-3000))
      throw error
    } finally {
      closeSync(fd)
    }
  }
}

async function build(stage) {
  const mobile = join(stage, 'mobile')
  const ios = join(mobile, 'ios')
  const derived = join(stage, 'Derived')
  copySources(stage)
  run('pnpm', ['install', '--frozen-lockfile'], mobile)
  await configureApp(mobile, id, options.icon)
  env.NODE_ENV = 'production'
  run(
    process.execPath,
    ['node_modules/expo/bin/cli', 'prebuild', '--platform', 'ios', '--no-install'],
    mobile
  )
  stripPush(ios)
  run('pod', ['install'], ios)
  console.log('Building and signing the Release app with Xcode…')
  writeFileSync(
    join(ios, '.xcode.env.local'),
    `export NODE_BINARY='${process.execPath.replaceAll("'", "'\\''")}'\nexport EXPO_PUBLIC_ORCA_NCA_IOS=1\n`
  )
  runXcode(
    [
      '-workspace',
      'NCA.xcworkspace',
      '-scheme',
      'NCA',
      '-configuration',
      'Release',
      '-sdk',
      'iphoneos',
      '-destination',
      device ? `platform=iOS,id=${device}` : 'generic/platform=iOS',
      ...(register ? ['-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration'] : []),
      '-derivedDataPath',
      derived,
      '-jobs',
      '10',
      '-quiet',
      'DEBUG_INFORMATION_FORMAT=dwarf',
      '-hideShellScriptEnvironment',
      `DEVELOPMENT_TEAM=${team}`,
      'COMPILER_INDEX_STORE_ENABLE=NO',
      'build'
    ],
    ios
  )
  const app = join(derived, 'Build/Products/Release-iphoneos/NCA.app')
  const profile = run(
    'security',
    ['cms', '-D', '-i', join(app, 'embedded.mobileprovision')],
    stage,
    true
  )
  // A profile also contains dates and certificate bytes which cannot be converted to JSON.
  const profileList = (key) =>
    JSON.parse(
      execFileSync('/usr/bin/plutil', ['-extract', key, 'json', '-o', '-', '-'], {
        encoding: 'utf8',
        input: profile
      })
    )
  const read = (key) =>
    run(
      '/usr/bin/plutil',
      ['-extract', key, 'raw', '-o', '-', join(app, 'Info.plist')],
      stage,
      true
    ).trim()
  check(
    read('CFBundleIdentifier') === id && read('CFBundleDisplayName') === 'NCA',
    'Unexpected application identity.'
  )
  check(existsSync(join(app, 'main.jsbundle')), 'Missing embedded JavaScript.')
  check(profileList('TeamIdentifier').includes(team), 'Unexpected signing team.')
  if (device) {
    check(
      profileList('ProvisionedDevices').includes(device),
      'Provisioning profile does not include this iPhone.'
    )
  }
  const payload = join(stage, 'Payload')
  const packaged = join(payload, 'NCA.app')
  const ipa = join(stage, 'NCA.ipa')
  run('ditto', [app, packaged], stage)
  run('codesign', ['--verify', '--deep', '--strict', packaged], stage)
  run('ditto', ['-c', '-k', '--norsrc', '--keepParent', payload, ipa], stage)
  mkdirSync(dirname(output), { recursive: true })
  copyFileSync(ipa, output, constants.COPYFILE_EXCL)
  console.log(`Created ${output}`)
  if (options.install) {
    run('xcrun', ['devicectl', 'device', 'install', 'app', '--device', device, packaged], stage)
  }
}

async function main() {
  validate()
  process.umask(0o077)
  const stage = mkdtempSync(join(tmpdir(), 'orca-nca-ios-'))
  try {
    await build(stage)
  } finally {
    if (options['keep-build']) {
      console.log(`Build directory: ${stage}`)
    } else {
      rmSync(stage, { recursive: true, force: true })
    }
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
