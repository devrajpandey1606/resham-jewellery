// Runs the batch named after # in the address, saves the pictures, then says it has finished.
(async () => {
  const b = BATCHES[location.hash.slice(1)]; if (!b) return fetch("/log", { method: "POST", body: "ERROR no such batch" });
  const say = async t => fetch("/log", { method: "POST", body: t });
  try {
    const g = gl.getExtension("WEBGL_debug_renderer_info"); await say("gpu " + gl.getParameter(g.UNMASKED_RENDERER_WEBGL));
    if (b.sheet) {
      const n = b.sheet.length, s = b.sheet[0].w, r = b.sheet[0].h, c = new OffscreenCanvas(s * b.cols, r * Math.ceil(n / b.cols)), x = c.getContext("2d");
      for (let i = 0; i < n; i++) { const t = await render(b.sheet[i]); x.drawImage(canvas, i % b.cols * s, Math.floor(i / b.cols) * r); await say(JSON.stringify(t)); }
      await fetch("/test/sheet.jpg", { method: "POST", body: await c.convertToBlob({ type: "image/jpeg", quality: .9 }) });
    } else for (const j of b) await say(JSON.stringify(await render(j)));
    await say("DONE");
  } catch (e) { await say("ERROR " + e); }
})();
