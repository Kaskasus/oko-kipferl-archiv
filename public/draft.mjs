// Each pending board is tied to one server revision. Keep the last transmitted
// snapshot until a server read confirms whether it arrived.
export function same(a,b) { return JSON.stringify(a) === JSON.stringify(b); }
export function reconcileDraft(draft, team) {
  if (!draft) return {draft:null,conflict:false};
  const matches = data => data && same(data.board,team.board) && same(data.marks,team.marks);
  if (matches(draft)) return {draft:null,conflict:false};
  if (draft.base === team.rev) {
    const next={...draft};delete next.sent;
    return {draft:next,conflict:false};
  }
  if (matches(draft.sent)) return {draft:{base:team.rev, board:draft.board, marks:draft.marks}, conflict:false};
  return {draft:null,conflict:true};
}
