// 4646 D2 (kart a, madde 2): Malzeme iste'de adet parça sayısıdır; miktar = adet x bir adetlik girdi, kartın biriminde. Sonuç binde bire
// yuvarlanır (stok miktarı üç ondalıklıdır) ve girdi alanına yazılacak biçimde döner (ondalık virgül, binlik ayıraç yok).
// Adet pozitif tam sayı değilse ya da bir adetlik bilinmiyorsa null: miktar uydurulmaz.
export function adetMiktari(adet: string, birAdet: string): string | null {
  const a = adet.trim();
  if (!/^\d+$/.test(a) || Number(a) <= 0) return null;
  const bir = Number(birAdet);
  if (!Number.isFinite(bir) || bir <= 0) return null;
  const binde = Math.round(Number(a) * Math.round(bir * 1000));
  const tam = Math.floor(binde / 1000), kalan = String(binde % 1000).padStart(3, '0').replace(/0+$/, '');
  return kalan === '' ? String(tam) : `${String(tam)},${kalan}`;
}
