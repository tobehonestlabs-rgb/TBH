/**
 * users_table.pfp has a column default: one shared placeholder image. Everyone who
 * skips the photo step (and every ghost account) gets it, so a non-empty pfp does
 * NOT mean the person chose a photo. Match on the file's unique name so this keeps
 * working if the Supabase host changes.
 */
export const DEFAULT_PFP_FILE = '3f7e0a3e-e7b8-44da-a478-1cbcc7087fc0_1760769651666.jpg'

/** True only when the user picked their own profile photo. */
export function hasOwnPhoto(pfp?: string | null): boolean {
  if (!pfp || !pfp.trim()) return false
  return !pfp.includes(DEFAULT_PFP_FILE)
}
