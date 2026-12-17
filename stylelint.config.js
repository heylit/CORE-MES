// Renk yalnız tokens.css içinde tanımlanır; ekran ve bileşen değişkeni kullanır.
// Uyarı anlamlı kural marka rengini (--hazard) değil uyarı sarısını (--uyari) kullanır.
export default {
  plugins: ['./stylelint-marka-uyari.js', './stylelint-dugme-rengi.js'],
  rules: { 'color-no-hex': true, 'tmi/marka-uyari-ayri': true, 'tmi/dugme-rengi-korunur': true },
  ignoreFiles: ['istemci/dist/**'],
  // Kural yalnız yapılandırmadan kapanır; dosya içi yorum ihlali gizleyemez.
  ignoreDisables: true,
  overrides: [{ files: ['istemci/src/ortak/tasarim/tokens.css'], rules: { 'color-no-hex': null } }],
};
