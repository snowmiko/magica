export declare const EXE_NAME: string

export interface EnsureDesktopResult {
  ok: boolean
  action: 'copied' | 'skipped-locked' | 'skipped-nosource' | 'failed'
  path?: string
  message: string
}

export declare function ensureDesktopExe(options: {
  source: string
  desktopCandidates?: string[]
  copy?: (source: string, target: string) => void
}): EnsureDesktopResult
