// Uzun liste hücrede ilk parçasıyla yazar; kalanı sayıyla, tamamı ipucundadır. Boş hücreyi (—) tablo çizer; bunun için bileşen değil,
// null dönebilen işlevdir.
export function kisaListe(l: readonly string[], gorunen = 1) {
  if (l.length === 0) return null;
  const kalan = l.length - gorunen;
  return <span title={l.join(', ')}>{l.slice(0, gorunen).join(', ')}{kalan > 0 && <small className="tc-ist-ipucu"> +{kalan}</small>}</span>;
}
