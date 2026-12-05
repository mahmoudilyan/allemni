/** Development and e2e switches. A packaged app ignores every one of them. */
export function devModes(isPackaged: boolean, env: NodeJS.ProcessEnv) {
  const on = (name: string) => !isPackaged && env[name] === '1'
  const phoneLocal = on('ALLEMNI_PHONE_LOCAL')
  return {
    /** say, afconvert and whisper-cli answer from a fixture clip and a fixed transcript. */
    fakeAudio: on('ALLEMNI_FAKE_AUDIO'),
    /** The phone server runs on plain http://127.0.0.1 without Tailscale. */
    phoneLocal,
    /** Plain http drops a Secure cookie, so only the local phone server leaves the flag off. */
    secureCookie: !phoneLocal,
    /** A userData directory of its own, so a run never shares the lock, cache or settings of an open app. */
    userDataDir: (!isPackaged && env['ALLEMNI_USER_DATA_DIR']) || null,
    /** A folder standing in for GitHub's yt-dlp release; plan setup downloads from it instead of finding a yt-dlp. */
    ytDlpRelease: (!isPackaged && env['ALLEMNI_FAKE_YTDLP_RELEASE']) || null,
  }
}
