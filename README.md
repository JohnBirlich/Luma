<p align="center"><img src="branding/icons/luma-128x128.png" width="80" alt=""></p>

# Luma

Luma is a music player for **Windows 10 and 11 (x64)**. Play files from your computer, tune in to live radio, or control VK Music and Yandex Music from **Now Playing**. You can also control a Spotify session in Microsoft Edge. Embedded Spotify playback is **in development**. You can listen to your local library offline without an account.

**[Download for Windows](https://github.com/JohnBirlich/Luma/releases/latest)** · [Release notes](https://github.com/JohnBirlich/Luma/releases) · [Themes and Liquid Glass](#themes-and-liquid-glass) · [Now Playing](#now-playing) · [Music services](#music-services)

![Luma Home showing the current track, a personalized mix and the playback queue](docs/screens/home.jpg)

## What's new in 4.0.0

- Use the same playback controls for local tracks and supported [music services](#music-services). Opening another tab leaves the selected player in control.
- Liquid Glass now extends to the desktop widget, library, equalizer, playlist controls and dialogs.
- Long lists render a window of rows. With automatic advance enabled, Luma can skip unreadable local tracks without getting stuck in a loop.

[Read the 4.0.0 release notes](docs/releases/4.0.0.md)

## Get started

1. Open the [latest release](https://github.com/JohnBirlich/Luma/releases/latest) and expand **Assets**. Choose **Luma-Player-Setup** to install Luma or **Luma-Portable** to run it directly. Both editions save your preferences in your Windows profile.
2. Download `SHA256SUMS.txt` from the same release. In PowerShell, open your download folder and run `Get-FileHash .\Luma-*.exe -Algorithm SHA256`. Compare the hash with the entry for your file. If they differ, discard the download.
3. Launch Luma. To switch to English, press **Ctrl+,** and choose **Appearance → Interface language → English**. You can set the language for dates and catalog data separately.
4. Press **Ctrl+O** or drag audio files into the window. You can also try the built-in demo tracks before adding your own music.

Check **Settings → App updates** for new versions. If Luma offers a download only, close the player before running the new version. Windows may show an unknown publisher warning for unsigned builds. Use the release files from this repository.

## Themes and Liquid Glass

Open **Settings → Appearance** to choose a theme. **Standard** pairs dark panels with amber accents. **Ocean** uses deep blues, **Lilac** uses purple tones and **Pine** uses forest greens.

**MacOS** gives Luma a light, macOS-inspired layout with floating navigation and a floating player. It runs on Windows like the other themes.

![The MacOS theme with Liquid Glass on the sidebar, queue and floating player](docs/screens/macos.jpg)

Turn on **Liquid Glass interface** to make panels translucent and add a highlight that follows the pointer across navigation controls. Luma remembers this setting separately for each theme. It starts on for MacOS and off for the other four themes.

## Now Playing

On **Home → For you**, the **Now Playing** card shows the current track and playback controls. Use the clock to set a sleep timer, the microphone to open karaoke or the expand button to see the player and upcoming tracks together.

![Full-screen Now Playing with the Vinyl layout, a nebula background and the Up next queue](docs/screens/now-playing.jpg)

Choose **Cover**, **Blur**, **Vinyl** or **Center** for the layout. Pick a background independently, from the moving lights of **Aurora** to the audio-reactive **Spectrum**. For a smaller view, keep the desktop mini-player open while you work in another window.

## Build your library

- **Add files.** Luma supports MP3, WAV, FLAC, OGG/OGA, OPUS, M4A, AAC and WEBM. Playback depends on the codec. Keep the originals in place because Luma stores their locations. Title, artist and artwork edits stay in your profile.
- **Make a mix.** On **Home → For you**, choose music from your collection, favorites or listening history. Select **Don’t recommend** to leave a track out of future mixes while keeping it in your library.
- **Import a playlist.** Open a service export or an M3U/M3U8 file, review the matches and skip any incorrect results. Luma builds the playlist from available tracks without downloading songs from the service.
- **Share music.** A `.luma.json` playlist contains track information without audio or private file paths. Sharing an individual local track saves a copy of the audio file.

## Music services

Open **Home** to choose a service. VK and Yandex Music use separate sign-in sessions inside Luma. Each service keeps its own queue. [Learn how playback controls work](docs/music-control.md)

### VK Music

You can start **VK Mix** from Home even before opening the VK tab. Sign in with the VK QR code or choose another sign-in method on the VK page. Start a track, then return to **For you** to control it from **Now Playing**. You can also replay tracks from **Recently on VK Music** without leaving Home. Playback stays in VK’s session, so these tracks do not enter your local queue or mixes.

### Yandex Music

Open **Yandex Music** and sign in with Yandex ID. Start a track on the site to see its artwork, title, artist and progress in Luma. You can pause, skip or seek from **Now Playing** when the web player supports those actions. Your account and subscription determine which recordings are available.

### Spotify — in development

On Windows x64, open **Spotify** in Luma, launch the official web player in Microsoft Edge and start a track. Select the corresponding media session in Luma. Audio stays in Edge. **Now Playing** and the bottom player show the controls that session supports.

If Luma can no longer identify the session, select it again. Your Spotify account determines which features are available. **Embedded playback of protected tracks is still in development.**

[Service setup guide (Russian)](docs/services-setup.md) · [How playback controls work (Russian)](docs/music-control.md)

## Search and radio

Search your library and open catalogs by artist or title. Check **Sources** to see which catalogs returned results. In **Radio**, browse stations or search by name, country, language or tag. Select **+** to save a station without starting playback.

![Luma Radio with station artwork, search, filters and playback controls](docs/screens/radio.jpg)

Use **←** and **→** to switch between live stations. Live streams do not support seeking. Stations marked **In your browser** open on the broadcaster’s website.

## Sound and lyrics

Open **Equalizer** in the sidebar to adjust ten bands for local files and demo tracks. Select a frequency below a slider to change the filter type, frequency and Q. **Auto headroom** lowers the preamp when you boost a band.

![Ten-band parametric equalizer with frequency response, filter settings and preamp](docs/screens/eq.jpg)

Select the microphone to open **Karaoke**. Place `Song.lrc` next to `Song.flac` or open a lyrics file manually. Select a timed line to jump to that part of the song. Plain text works without timestamps.

## Privacy and integrations

- **Auto search** is on by default. Turn it off to send online catalog queries only when you choose to search online.
- **Discord Rich Presence** is on for new profiles. Luma can send the current title and artist to the local Discord client. Discord’s activity settings control who can see them.
- **Last.fm** and **ListenBrainz** require separate setup and permission to share listening activity. Online lyrics searches send track information to the selected provider. See the [service and privacy guide (Russian)](docs/services-setup.md) for details.

## Build from source

Use Git and Node.js 22.12 or later in the 22.x series. For a full Windows build, install Visual Studio Build Tools with **Desktop development with C++**, MSVC x64 and the Windows SDK.

```powershell
git clone https://github.com/JohnBirlich/Luma.git
cd Luma
npm.cmd ci
npm.cmd run dev
```

The `main` branch may be ahead of the published app. To reproduce a release, check out its [tag](https://github.com/JohnBirlich/Luma/releases) before running `npm.cmd ci`.

| Command | Purpose |
| --- | --- |
| `npm.cmd run typecheck` and `npm.cmd test` | Check types and run unit tests |
| `npm.cmd run build` | Build the interface, Electron app and native Windows helpers |
| `npm.cmd run test:runtime` and `npm.cmd run test:desktop` | Check Electron isolation and desktop workflows after building |
| `npm.cmd run scan:secrets` and `npm.cmd run audit:electron` | Scan for committed secrets and check the pinned Electron version |
| `npm.cmd run dist:win` | Build the Windows x64 installer and portable executable |

[GNU GPL v3](LICENSE) · [Report a vulnerability privately](https://github.com/JohnBirlich/Luma/security/advisories/new) · [Security policy (Russian)](SECURITY.md)
