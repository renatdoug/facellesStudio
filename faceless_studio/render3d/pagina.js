// Ponte entre o render.mjs e o cenário pedido: carrega a fonte do Studio e o cenário, e expõe renderAt(t).
window.preparar = async (job) => {
  try {
    const face = new FontFace('Studio', 'url(/fonte)');
    document.fonts.add(await face.load());
  } catch (e) {
    console.log('fonte do Studio não carregou; usando a padrão do navegador');
  }
  const mod = await import(`./cenarios/${job.cenario}.js`);
  const cena = mod.criar(job);
  window.renderAt = (t) => cena.renderAt(t);
  return true;
};
window.pronto = true;
