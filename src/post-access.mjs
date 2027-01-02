// Ask the database with the current session. The feed's peer list includes
// follows, so it cannot decide who can read a restricted discussion.
export function createAccessCheck(state, client, discard) {
  return async function checkAccess(linkId) {
    const viewer = state.user?.id;
    const candidates = state.posts.filter(p => linkId !== undefined
      ? String(p.id) === linkId
      : p.audience === 'peers' && p.author_id !== viewer);
    const denied = new Set();
    for (let i = 0; i < candidates.length; i += 50) {
      const batch = candidates.slice(i, i + 50);
      let allowed = new Set();
      try {
        const result = await client.from('posts').select('id').in('id', batch.map(p => p.id));
        if (!result.error) allowed = new Set(result.data.map(p => String(p.id)));
      } catch {
        // Hide unconfirmed entries until the next successful feed load.
      }
      if (viewer !== state.user?.id) return;
      for (const p of batch) if (!allowed.has(String(p.id))) denied.add(String(p.id));
    }
    if (denied.size) discard(denied);
  };
}
