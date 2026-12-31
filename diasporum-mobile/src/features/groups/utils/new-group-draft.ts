/**
 * The people chosen on the first New group screen, handed to the second
 * (name and settings). In memory only; cleared when a new flow starts and
 * once the group is created.
 */
import type { GroupCandidate } from '../types/group-types';

let chosen: GroupCandidate[] = [];

export const newGroupDraft = {
  get: (): GroupCandidate[] => chosen,
  set: (people: GroupCandidate[]) => { chosen = [...people]; },
  clear: () => { chosen = []; },
};
