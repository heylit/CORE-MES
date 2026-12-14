// --hazard marka rengidir (lacivert); uyarı, ayar durumu ve kategorik sarı --uyari ile çizilir. Uyarı anlamlı bir kural
// --hazard kullanırsa uyarı maviye döner. Seçici ya da özel özellik adındaki kelimeye bakılır; kelime sınırıyla eşleşir
// ("low" ayrı kelimeyse yakalanır, "flow" yakalanmaz). Odak halkası marka rengidir, taranmaz.
import stylelint from 'stylelint';

export const KURAL_ADI = 'tmi/marka-uyari-ayri';
export const UYARI_KELIMELERI = new Set([
  'uyari', 'warn', 'sari', 'ayar', 'setup', 'tampon', 'yakin', 'low', 'eski', 'fark', 'sapmali', 'bekliyor', 'engel',
  'hatali', 'taslak', 'degisti', 'degisiklik', 'due', 'late', 'slow', 'donmus', 'sorun', 'hazard', 'gec', 'unlem',
]);
const MARKA = /var\(--(hazard|on-hazard|hazard-ink)\)/;
const uyariMi = (metin) => metin.toLowerCase().split(/[^a-z0-9]+/).some((k) => UYARI_KELIMELERI.has(k));
const mesajlar = stylelint.utils.ruleMessages(KURAL_ADI, {
  ihlal: (secici) => `"${secici}" uyarı anlamlı: --hazard (marka) yerine --uyari kullanın`,
});

const kural = (acik) => (kok, sonuc) => {
  if (!acik) return;
  kok.walkDecls((bildirim) => {
    if (!MARKA.test(bildirim.value)) return;
    const ust = bildirim.parent;
    if (!ust || ust.type !== 'rule') return;
    const secici = ust.selector;
    if (/focus/.test(secici) || /^(:root|\[data-theme)/.test(secici.trim())) return;
    if (uyariMi(secici) || (bildirim.prop.startsWith('--') && uyariMi(bildirim.prop))) {
      stylelint.utils.report({ ruleName: KURAL_ADI, result: sonuc, node: bildirim, message: mesajlar.ihlal(secici) });
    }
  });
};
kural.ruleName = KURAL_ADI;
kural.messages = mesajlar;

export default stylelint.createPlugin(KURAL_ADI, kural);
