import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../../..')

export function copySources(stage) {
  // Only tracked inputs. Keep personal .env files, native projects and credentials out of the build.
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--',
      'mobile',
      'src/shared',
      'src/packages/process-host',
      'config/pnpmfile.cjs'
    ],
    { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
  )
  for (const file of files.split('\0')) {
    if (!file || file === 'mobile/app.config.js') {
      continue
    }
    const destination = join(stage, file)
    mkdirSync(dirname(destination), { recursive: true })
    copyFileSync(join(root, file), destination)
  }
}

function installedIcon() {
  const app = '/Applications/NCA.app/Contents'
  const plist = join(app, 'Info.plist')
  if (!existsSync(plist)) {
    return
  }
  const icon = execFileSync(
    '/usr/bin/plutil',
    ['-extract', 'CFBundleIconFile', 'raw', '-o', '-', plist],
    { encoding: 'utf8' }
  ).trim()
  if (!icon || icon.includes('/')) {
    throw new Error('Pass --icon with a PNG or ICNS file.')
  }
  return join(app, 'Resources', extname(icon) ? icon : icon + '.icns')
}

async function stageIcon(mobile, source) {
  let src = source ? resolve(source) : installedIcon()
  if (!src || !existsSync(src)) {
    throw new Error('Install NCA.app or pass --icon /path/to/icon.icns (or a square PNG).')
  }
  if (extname(src).toLowerCase() === '.icns') {
    const dir = join(dirname(mobile), 'nca.iconset')
    execFileSync('/usr/bin/iconutil', ['-c', 'iconset', src, '-o', dir])
    src = ['icon_512x512@2x.png', 'icon_512x512.png', 'icon_256x256@2x.png']
      .map((name) => join(dir, name))
      .find((name) => existsSync(name))
  }
  if (!src || extname(src).toLowerCase() !== '.png') {
    throw new Error('Expected a PNG or ICNS with a 512px or larger icon.')
  }
  const require = createRequire(join(mobile, 'package.json'))
  const { generateImageAsync } = require(
    require.resolve('@expo/image-utils', { paths: [require.resolve('expo')] })
  )
  const image = await generateImageAsync(
    { projectRoot: mobile, cacheType: 'nca-ios' },
    {
      src,
      name: 'NCA.png',
      width: 1024,
      height: 1024,
      resizeMode: 'cover',
      removeTransparency: true,
      backgroundColor: '#111111'
    }
  )
  writeFileSync(join(mobile, 'assets/icon.png'), image.source)
  copyFileSync(src, join(mobile, 'assets/splash-icon.png'))
}

export async function configureApp(mobile, bundleId, icon) {
  await stageIcon(mobile, icon)
  const path = join(mobile, 'app.json')
  const config = JSON.parse(readFileSync(path, 'utf8'))
  const app = config.expo
  app.name = 'NCA'
  app.slug = 'orca-nca'
  app.scheme = 'orca-nca'
  app.ios.icon = app.icon
  app.ios.bundleIdentifier = bundleId
  app.ios.buildNumber = String(Math.floor(Date.now() / 1000))
  app.ios.infoPlist.CFBundleDisplayName = app.name
  app.plugins = app.plugins.filter((plugin) => plugin !== 'expo-notifications')
  writeFileSync(path, JSON.stringify(config, null, 2) + '\n')
}

// Expo autolinking can still add push entitlements even when its config plugin is omitted.
export function stripPush(ios) {
  const icons = join(ios, 'NCA/Images.xcassets/AppIcon.appiconset')
  const assets = JSON.parse(readFileSync(join(icons, 'Contents.json'), 'utf8'))
  if (!assets.images.some((image) => image.filename && existsSync(join(icons, image.filename)))) {
    throw new Error('Expo did not generate the NCA app icon.')
  }
  const file = join(ios, 'NCA', 'NCA.entitlements')
  const plist = execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file], {
    encoding: 'utf8'
  })
  if ('aps-environment' in JSON.parse(plist)) {
    execFileSync('/usr/bin/plutil', ['-remove', 'aps-environment', file])
  }
  const info = join(ios, 'NCA', 'Info.plist')
  const data = JSON.parse(
    execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', info], { encoding: 'utf8' })
  )
  if (data.UIBackgroundModes?.includes('remote-notification')) {
    const keep = data.UIBackgroundModes.filter((mode) => mode !== 'remote-notification')
    execFileSync(
      '/usr/bin/plutil',
      keep.length
        ? ['-replace', 'UIBackgroundModes', '-json', JSON.stringify(keep), info]
        : ['-remove', 'UIBackgroundModes', info]
    )
  }
}
