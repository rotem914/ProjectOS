// Mod-state.d.ts: every value the mods keep in the session, in one place.
//
// A plugin names one contract file, and Claude Code holds each stored value
// to the type written here. Every part of the plugin that keeps a value adds
// its types and its keys to this file, and imports the types from it.
//
// Today only the band above the message box keeps values. The band never
// runs git while it draws. It gathers these values in the background and
// draws from them, so a slow disk or a silent network can never hold up a
// prompt. The live reply check keeps nothing here: its few values live in
// its own module.

/**
 * Where the checked out branch stands against its online copy.
 *
 * `unknown` draws nothing: git did not answer, or there is no branch to
 * speak of. `none` is a branch that was never put online. `tracked` carries
 * the count of commits waiting to be pushed and where they would go; `url`
 * is null when git could not name the address, and then no Push is offered.
 */
export type ProjectBandOnline =
  | { kind: 'unknown' }
  | { kind: 'none' }
  | {
      kind: 'tracked'
      remote: string
      ref: string
      url: string | null
      ahead: number
    }

/** The git repository the session was opened in. */
export type ProjectBandRepo = {
  /** The repository's top folder, as git spells it. */
  top: string
  /** The branch checked out; null when there is none or git did not say. */
  branch: string | null
  /** Files with uncommitted changes; null when git did not answer in time. */
  files: number | null
  /**
   * How many of those files this conversation did not change: another chat's
   * work, or the owner's own hand. Null, or absent in a value an earlier
   * version kept, when that is not known, and read the same as none.
   */
  others?: number | null
  online: ProjectBandOnline
  /**
   * True when a push from the row does everything a push from the owner's git
   * app would. False when the project has a push step of its own (a check, an
   * upload of large files), which a push from the row would skip, and false
   * too when that could not be read.
   */
  canPushHere: boolean
}

/** Everything the row draws from. Each part is written as it is gathered. */
export type ProjectBandFacts = {
  /**
   * The project's name, which the row shows as its label: the repository's
   * name as its online address spells it, the top folder's name when it has
   * no online copy, or the session folder's name outside a repository. Null
   * until git has been asked. A value kept by an earlier version of the mod
   * has no such key, and reads the same as null.
   */
  project?: string | null
  /** Null outside a git repository, and until git has answered. */
  repo: ProjectBandRepo | null
  /** The shortcut phrases the project's CLAUDE.md carries as headings. */
  shortcuts: string[]
  /**
   * Set only while the plugin copy of the kit is behind its online copy, with
   * the count of commits it is missing; 0 when git could not count them.
   */
  pluginUpdate: { dir: string; behind: number } | null
  /**
   * How full the conversation is, as a whole percentage. Null before the
   * conversation's first answer and right after a compaction. A value kept by
   * an earlier version of the mod has no such key, and reads the same as null.
   */
  fill?: number | null
  /**
   * How much of the account's five-hour window is used, as a whole
   * percentage, the "Session limit" of the app's usage box (owner,
   * 2026-10-16). Null off a subscription or before the first reading.
   */
  session?: number | null
  /**
   * When that window resets, as the engine's ISO 8601 timestamp; null or no
   * such key when it reported none (owner, 2026-11-04: the ring's card says
   * when it resets).
   */
  sessionResets?: string | null
  /**
   * The minute of the last timed pass, written only while a reset time is
   * known, so the row draws again each minute and the card's time left stays
   * true. No such key reads as none.
   */
  minute?: number
  /**
   * How many heavy things in the project wait for the owner's word: leftovers
   * and backups over 1 GB, as the kit's own listing counts them. Null when
   * there are none, when the project has no such listing, and until it ran.
   */
  heavy?: number | null
  /**
   * True while fast mode is on in this conversation, as far as the row can
   * tell from the words that switch it: its own button's, and the owner's.
   * A value kept by an earlier version of the mod has no such key, and reads
   * the same as false.
   */
  isFast?: boolean
  /**
   * Whether Go conversation is on in this conversation: replies leave the
   * reply format until the owner says Conversations off. A value kept by an
   * earlier version of the mod has no such key, and reads the same as false.
   */
  isConversation?: boolean
  /**
   * The words the last reply asked the owner to say, three at most, until
   * the next prompt enters; the row offers each as a button. A value kept by
   * an earlier version of the mod has no such key, and reads as none.
   */
  asked?: string[]
  /**
   * How old the newest backup ZIP in the project's backups folder is, in
   * whole days. Null when the project has no backup shortcut, when no ZIP is
   * there, and until it was looked for.
   */
  backup?: { days: number } | null
  /**
   * Whether the project's local address answers: the one its CLAUDE.md names
   * (a localhost URL). Null, or no such key, when the file names none and
   * until the address was asked.
   */
  server?: 'up' | 'down' | null
  /**
   * True where this Claude Code offers the /deep-research command, so the
   * More list can carry a button for it. No such key reads the same as false.
   */
  hasResearch?: boolean
  /**
   * True where the project carries the kit (its marker file) while its
   * CLAUDE.md has no `Go update kit` heading yet: an install older than that
   * shortcut. The update button is then shown anyway, and sends the whole
   * instruction in place of the phrase. No such key reads the same as false.
   */
  isUpdateByLink?: boolean
  /**
   * The kit's newest commit online, as the plugin copy's last check heard it.
   * Null, or no such key, when this computer has no plugin copy or the check
   * could not be made.
   */
  kitHead?: string | null
  /**
   * The kit commit this project stands on, from project-os/Kit-version.json.
   * Null, or no such key, when the project records none.
   */
  kitCommit?: string | null
  /**
   * True where the project carries the kit's marker file and is not the kit
   * repository itself. No such key reads the same as false.
   */
  hasKit?: boolean
  /**
   * True where the project carries the kit and git says it has no repository
   * yet: a fresh install, before the first Go commit makes one. The row then
   * offers its shortcuts with nothing counted. No such key reads the same as
   * false.
   */
  isNew?: boolean
  /**
   * The age, in days, at which the owner pressed the backup's quiet words
   * away. They stay out of the row until the backup is older than this.
   * Null, or no such key, when they were never pressed away.
   */
  backupHidden?: number | null
  /**
   * True for a conversation the desktop app kept ready, until its first
   * prompt enters: Claude Code lets a plugin send nothing before that, so the
   * row offers no button that sends words. No such key reads the same as
   * false.
   */
  isUnstarted?: boolean
}

/**
 * The one question the row can have open. It is asked in the row itself,
 * where the keyboard already is. `askedAt` is when it was put: a yes that
 * comes right after it is the second half of a double press, and a question
 * nobody answers is taken back after a while.
 */
export type ProjectBandAsk =
  | {
      kind: 'push'
      top: string
      branch: string
      url: string
      commits: number
      askedAt: number
    }
  | { kind: 'update'; dir: string; url: string | null; askedAt: number }
  | { kind: 'more'; phrases: string[]; hasUpdate: boolean; askedAt: number }

/** What is running right now, so a second press does nothing. */
export type ProjectBandBusy = {
  isPushing: boolean
  isUpdating: boolean
  /**
   * The phrases whose words a press sent and the engine still holds, a reply
   * being on its way; each button reads with three dots meanwhile. A value
   * kept by an earlier version of the mod has no such key, and reads as none.
   */
  sending?: string[]
}

// The keys are spelled out here, under the plugin's own name: the check that
// reads a plugin before it loads looks each key up in this block.
declare module 'claude-code' {
  interface PluginState {
    'project-os': {
      bandFacts: ProjectBandFacts | null
      bandAsk: ProjectBandAsk | null
      bandBusy: ProjectBandBusy
    }
  }
}
