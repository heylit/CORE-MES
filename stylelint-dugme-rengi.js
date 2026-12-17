// Ekran kökündeki "button { font: inherit; color: inherit }" sıfırlaması ortak düğmenin (.tc-dugme) tür rengini ezer:
// ".kok button" özgüllüğü .tc-dugme-birincil'den yüksektir, dolu mavi düğmede yazı çevrenin gri rengine döner (4547, 4572).
// Böyle bir sıfırlama ortak düğmeyi :not(:where(.tc-dugme)) ile dışarıda bırakır; :where özgüllüğü artırmaz.
// Yalnız font ve renk sıfırlayan kural taranır: başka özellik de yazan kural ham düğmeye özel stildir.
import stylelint from 'stylelint';

export const KURAL_ADI = 'tmi/dugme-rengi-korunur';
const SIFIRLAMA = /^(font(-[a-z-]+)?|color)$/i;
const mesajlar = stylelint.utils.ruleMessages(KURAL_ADI, {
  ihlal: (secici) => `"${secici}" ortak düğmenin yazı rengini ezer: "button:not(:where(.tc-dugme))" yazın`,
});

const kural = (acik) => (kok, sonuc) => {
  if (!acik) return;
  kok.walkRules((k) => {
    const bildirimler = k.nodes.filter((n) => n.type === 'decl');
    if (bildirimler.length === 0 || !bildirimler.every((b) => SIFIRLAMA.test(b.prop))) return;
    const renk = bildirimler.find((b) => b.prop.toLowerCase() === 'color' && b.value.trim().toLowerCase() === 'inherit');
    if (!renk) return;
    for (const secici of k.selectors) {
      if (/\s+button$/.test(secici.trim())) {
        stylelint.utils.report({ ruleName: KURAL_ADI, result: sonuc, node: renk, message: mesajlar.ihlal(secici.trim()) });
      }
    }
  });
};
kural.ruleName = KURAL_ADI;
kural.messages = mesajlar;

export default stylelint.createPlugin(KURAL_ADI, kural);
