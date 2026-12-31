import type { FaceGroup } from './types'

/** The server's MIN_GROUP: with fewer faces a group is not listed in "¿Quién es?". */
const MIN_GROUP = 3

/** The list once a group has `left` faces without a name: its new size, or gone when it is too small. */
export function withGroupLeft(groups: FaceGroup[], key: string, left: number): FaceGroup[] {
  return groups.flatMap((g) => (g.key !== key ? [g] : left >= MIN_GROUP ? [{ ...g, size: left }] : []))
}
