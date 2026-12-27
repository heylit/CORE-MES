import type { KmAyirmaKalani, KmAyirmaOnizlemesi, KmAyrilamamaNedeni } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';

// 4877 D3c: sınır dışı ölçümde ayrılan ve ayrılamayan parçanın ekranda yazılışı.
const YER_ADI: Readonly<Record<KmAyirmaKalani['yer'], string>> = {
  'sonraki-adim': 'sonraki adımda', yolda: 'yolda', fasonda: 'fasonda', numunede: 'numune kutusunda', sevkte: 'sevk emrinde', lotta: 'başka lotta',
  gecmis: 'geçmiş girişte', bulunamadi: 'yeri bulunamadı',
};
export const kalanMetni = (kalan: readonly KmAyirmaKalani[]): string | null =>
  (kalan.length === 0 ? null : kalan.map((k) => `${String(k.adet)} adet ${YER_ADI[k.yer]}`).join(', '));

export const NEDEN_METNI: Readonly<Record<KmAyrilamamaNedeni, string>> = {
  makine: 'Ölçümün makinesi bilinmiyor; makine seçilmeden parça ayrılamaz.', isEmri: 'Ölçümün iş emri bilinmiyor; iş emri ve makine seçilmeden parça ayrılamaz.',
  emirKapandi: 'Emrin kapanışı tamamlandı; parça ayrılmaz.', parcaYok: 'Ayrılabilecek parça yok.', hata: 'Ayırma sırasında hata oldu.',
};

// Cevabı veren operatör de olabilir ve makine o pencerede seçilmez; seçimi kalite kendi listesinde yapar.
const SECILMEMIS: Partial<Record<KmAyrilamamaNedeni, string>> = {
  makine: 'Ölçümün makinesi bilinmiyor. Parça şimdi ayrılmaz; kalite makineyi Kalite işleri\'nde seçer.',
  isEmri: 'Ölçümün iş emri bilinmiyor. Parça şimdi ayrılmaz; kalite iş emrini ve makineyi Kalite işleri\'nde seçer.',
};
// Hangi parçanın bozuk olduğu bilinmez; aralığın tamamı ayrılır, bu yüzden "en çok".
export const ayirmaOzeti = (o: Pick<KmAyirmaOnizlemesi, 'ayrilacak' | 'neden'>): string =>
  (o.ayrilacak > 0 ? `En çok ${String(o.ayrilacak)} parça kalite kararına ayrılacak.` : SECILMEMIS[o.neden ?? 'parcaYok'] ?? NEDEN_METNI[o.neden ?? 'parcaYok']);

// Makinesi bilinen ölçümde sonraki sayım da tutulur.
export const sonrakiSayimMetni = (o: Pick<KmAyirmaOnizlemesi, 'neden'>): string | null =>
  (o.neden === null || o.neden === 'parcaYok' ? 'Makine durmaz. Bu ölçü uygun çıkana kadar burada sayılan parça da ayrılır.' : null);
