(function (root) {
  'use strict';
  const origin = 'https://eclass.mnm.ac.kr';
  const courseId = '889';
  const courseUrl = `${origin}/course/view.php?id=${courseId}`;
  const kinds = { course: '/course/view.php', detail: '/mod/vod/view.php', viewer: '/mod/vod/viewer.php' };
  function parse(raw, kind) {
    try {
      const u = new URL(raw, origin);
      const id = u.searchParams.get('id');
      if (u.origin !== origin || u.pathname !== kinds[kind] || !/^\d+$/.test(id || '')) return null;
      if (kind === 'course' && id !== courseId) return null;
      return { id, url: `${origin}${kinds[kind]}?id=${id}` };
    } catch { return null; }
  }
  function queueFrom(links) {
    const seen = new Set();
    return (Array.isArray(links) ? links : []).flatMap(link => {
      const item = parse(link.url, 'detail');
      if (!item || seen.has(item.id)) return [];
      seen.add(item.id);
      const title = String(link.title || '').replace(/\s*VOD\s*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 200);
      return [{ ...item, title: title || `강의 ${item.id}` }];
    });
  }
  function matches(state, tabId, raw, kind) {
    const item = parse(raw, kind);
    return Boolean(state?.active && item && state.ownerTabId === tabId &&
      (kind === 'course' || state.queue[state.index]?.id === item.id));
  }
  function validEnd(sample) {
    return sample?.trusted === true && sample?.ended === true && sample?.played === true &&
      sample?.visible === true && Number.isFinite(sample.duration) && sample.duration > 0 &&
      Number.isFinite(sample.currentTime) && Math.abs(sample.duration - sample.currentTime) < 1;
  }
  const api = { origin, courseUrl, parse, queueFrom, matches, validEnd };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MNMHelper = api;
})(globalThis);
