export type OrderedTab = {
  pinned: boolean
  /** -1 for ungrouped tabs */
  groupId: number
}

export type GroupMove = {
  groupId: number
  /** Index of the group's first tab after the move */
  index: number
}

const UNGROUPED = -1

/**
 * Plan the tab group moves that put every group before all ungrouped tabs.
 *
 * `tabs` must be in browser order (ascending tab index) and belong to a
 * single window. Only groups are moved, so group membership and the order of
 * tabs inside groups are untouched. Groups keep their relative order (by
 * their first tab), ungrouped tabs keep theirs as they are merely displaced,
 * and pinned tabs stay in front of everything.
 */
export function planGroupsFirst(tabs: OrderedTab[]): GroupMove[] {
  const pinnedCount = tabs.filter(tab => tab.pinned).length
  const rest = tabs.filter(tab => !tab.pinned).map(tab => tab.groupId)

  const order: number[] = []
  for (const groupId of rest) {
    if (groupId !== UNGROUPED && !order.includes(groupId)) order.push(groupId)
  }

  const moves: GroupMove[] = []
  let placed = 0
  let layout = rest

  for (const groupId of order) {
    const size = layout.filter(id => id === groupId).length
    const start = layout.indexOf(groupId)

    if (start !== placed) {
      moves.push({ groupId, index: pinnedCount + placed })

      const others = layout.filter(id => id !== groupId)
      layout = [
        ...others.slice(0, placed),
        ...Array<number>(size).fill(groupId),
        ...others.slice(placed),
      ]
    }

    placed += size
  }

  return moves
}
