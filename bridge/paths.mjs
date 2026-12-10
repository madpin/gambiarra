/**
 * Where the bridge keeps its files. No secrets live here: the socket is only reachable by your own user.
 *
 *   state   $GAMBIARRA_STATE or $XDG_STATE_HOME/gambiarra or ~/.local/state/gambiarra   (bridge.sock, bridge.log, host.log)
 *   config  $GAMBIARRA_HOME  or $XDG_CONFIG_HOME/gambiarra or ~/.config/gambiarra        (host.sh: what the browser starts)
 *   backups $GAMBIARRA_BACKUPS or $XDG_DATA_HOME/gambiarra/backups or ~/.local/share/gambiarra/backups   (the automatic backup)
 */
import { homedir } from 'node:os'
import { join } from 'node:path'

export function paths(env = process.env) {
  const config = env.GAMBIARRA_HOME || join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'gambiarra')
  const state = env.GAMBIARRA_STATE || join(env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'gambiarra')
  const backups = env.GAMBIARRA_BACKUPS || join(env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'gambiarra', 'backups')
  return {
    config,
    state,
    backups,
    launcher: join(config, 'host.sh'),
    backupLauncher: join(config, 'backup-host.sh'),
    // macOS allows 104 bytes for a socket path: keep the name short
    socket: join(state, 'bridge.sock'),
    logFile: join(state, 'bridge.log'),
    hostLog: join(state, 'host.log'),
    // From the first design (a token and a server you had to start): only used to clean up
    legacy: [join(config, 'bridge.json'), join(state, 'bridge.pid'), join(state, 'server.out')],
  }
}
