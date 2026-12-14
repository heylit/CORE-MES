// Renk yalnız tokens.css içinde tanımlanır; ekran ve bileşen değişkeni kullanır.
// Uyarı anlamlı kural marka rengini (--hazard) değil uyarı sarısını (--uyari) kullanır.
export default {
  plugins: ['./stylelint-marka-uyari.js'],
  rules: { 'color-no-hex': true, 'tmi/marka-uyari-ayri': true },
  ignoreFiles: ['istemci/dist/**'],
  // Kural yalnız yapılandırmadan kapanır; dosya içi yorum ihlali gizleyemez.
  ignoreDisables: true,
  overrides: [{ files: ['istemci/src/ortak/tasarim/tokens.css'], rules: { 'color-no-hex': null } }],
};
