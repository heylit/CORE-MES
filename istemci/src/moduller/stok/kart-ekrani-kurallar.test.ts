import { describe, expect, it } from 'vitest';
import type { OkutCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { adetToplami, gelenMetni, cubukToplami, girenAdet, kartEkraniMi, kartHali, kartinSatiri, olcuBul, parcaGirdileri, terminalAdresi, URETIM_YETKISI_YOK, yerMetni, type KartAdimi, type KartEmri } from './kart-ekrani-kurallar.ts';

// 4704: okutulan kartın ekranı duruma göre tek ana düğme gösterir; düğme açılacak adımı taşır.
const adim = (isEmriId: number, ek: Partial<KartAdimi> = {}): KartAdimi => ({
  isEmriId, opNo: isEmriId * 10, ad: `Adım ${String(isEmriId)}`, istasyon: { id: 4, ad: 'Freze 2' }, fason: false, durum: 'bekliyor', hedef: 20, biten: 0, hatali: 0, kalan: 20, baslatilabilir: true, calisma: null, ...ek,
});
const emir = (adimlar: KartAdimi[], ek: Partial<KartEmri> = {}): KartEmri => ({
  uretimEmriId: 30, parcaNo: 'ORN-1', parcaAd: 'Örnek mil', revizyon: null, adet: 20, durum: 'basladi', adimlar, kartAdedi: 20, hedefAdimlar: adimlar.map((a) => a.isEmriId), engel: null, ...ek,
});
const hal = (e: KartEmri, ek: Partial<Omit<Parameters<typeof kartHali>[0], 'emir'>> = {}) => {
  const h = kartHali({ emir: e, gelenVar: false, burada: false, gonderilir: false, bekleyenVar: false, uretir: true, ...ek });
  return { hal: h.hal, ana: h.ana.map((x) => `${x.tur}:${String(x.adim?.isEmriId)}`), ikinci: h.ikinci?.tur ?? null, neden: h.neden };
};

describe('4704 kart ekranı kuralları', () => {
  it('parça yolda: önce teslim alınır, sonra adımın işi açılır; ikinci düğme yalnız teslim al', () => {
    expect(hal(emir([adim(2)]), { gelenVar: true })).toEqual({ hal: 'yolda', ana: ['al-ac:2'], ikinci: 'al', neden: null });
    expect(hal(emir([adim(2)]), { gelenVar: true, uretir: false })).toEqual({ hal: 'yolda', ana: ['al:2'], ikinci: null, neden: URETIM_YETKISI_YOK });
    expect(hal(emir([adim(2, { durum: 'tamam' })]), { gelenVar: true }).ana).toEqual(['al:2']);
  });

  it('malzeme burada: iş başlamamışsa aç, çalışıyorsa geç; biten parça ikinci düğmeyle gider', () => {
    expect(hal(emir([adim(2)]), { burada: true })).toEqual({ hal: 'hazir', ana: ['isi-ac:2'], ikinci: null, neden: null });
    expect(hal(emir([adim(2, { durum: 'calisiyor' })]), { burada: true, gonderilir: true })).toEqual({ hal: 'suruyor', ana: ['isi-ac:2'], ikinci: 'gonder', neden: null });
    expect(hal(emir([adim(2, { durum: 'calisiyor' })]), { gonderilir: true, uretir: false }).ana).toEqual(['gonder:2']);
  });

  it('aynı istasyonda iki açılabilir adım: ikisi de ayrı düğmedir, sistem seçmez', () => {
    expect(hal(emir([adim(2), adim(3)]), { burada: true }).ana).toEqual(['isi-ac:2', 'isi-ac:3']);
    expect(hal(emir([adim(2), adim(3)]), { gelenVar: true }).ana).toEqual(['al-ac:2', 'al-ac:3']);
  });

  it('parça önceki istasyonda hazır: önce teslim alınır, başlatılabilen iş ikinci düğmedir', () => {
    expect(hal(emir([adim(2, { baslatilabilir: false })]), { bekleyenVar: true })).toEqual({ hal: 'bekleyen', ana: ['onceki-al:2'], ikinci: null, neden: null });
    expect(hal(emir([adim(2)]), { bekleyenVar: true }).ikinci).toBe('isi-ac');
    expect(hal(emir([adim(2)]))).toEqual({ hal: 'hazir', ana: ['isi-ac:2'], ikinci: null, neden: 'Malzemesi bu istasyonda görünmüyor.' });
  });

  it('parçanın bir kısmı buradayken öncekinde bekleyen ana düğme olmaz: iş açılır, yetkisi yoksa nedeni yazar', () => {
    expect(hal(emir([adim(2)]), { burada: true, bekleyenVar: true })).toEqual({ hal: 'hazir', ana: ['isi-ac:2'], ikinci: null, neden: null });
    expect(hal(emir([adim(2)]), { burada: true, bekleyenVar: true, uretir: false })).toEqual({ hal: 'baska', ana: [], ikinci: null, neden: URETIM_YETKISI_YOK });
  });

  it('adım bitti: parça gönderilir; gönderilecek parça ya da sıra yoksa düğme yok, nedeni yazar', () => {
    const bitti = emir([adim(2, { durum: 'tamam' })]);
    expect(hal(bitti, { gonderilir: true })).toEqual({ hal: 'gonder', ana: ['gonder:2'], ikinci: null, neden: null });
    expect(hal(bitti)).toMatchObject({ hal: 'baska', ana: [], neden: 'Bu istasyondaki adım bitti; gönderilecek parça yok.' });
    expect(hal(emir([adim(2, { baslatilabilir: false })]))).toMatchObject({ hal: 'baska', ana: [], neden: 'Sıra bu adımda değil; önceki adımın parçası bekleniyor.' });
  });

  it('kalite engelinde iş açılmaz ve parça gönderilmez, yoldaki teslim yine alınır; kapanmış emirde iş açılmaz', () => {
    const engelli = emir([adim(2)], { engel: 'Kalite kararı bekliyor.' });
    expect(hal(engelli, { burada: true, gonderilir: true })).toEqual({ hal: 'baska', ana: [], ikinci: null, neden: 'Kalite kararı bekliyor.' });
    expect(hal(engelli, { gelenVar: true })).toEqual({ hal: 'yolda', ana: ['al:2'], ikinci: null, neden: 'Kalite kararı bekliyor.' });
    expect(hal(emir([adim(2)], { durum: 'iptal' }), { burada: true })).toMatchObject({ ana: [], neden: 'Emir iptal; iş açılmaz.' });
  });

  it('Giren: işlenen ile eldekinin toplamı, kalanı aşmaz; elde bilinmiyorsa "bilinmiyor", kalanı olmayan adımda işlenen', () => {
    const a = { biten: 5, hatali: 1, kalan: 14 };
    expect([girenAdet(a, 4), girenAdet(a, 100), girenAdet(a, null), girenAdet({ ...a, kalan: 0 }, null)]).toEqual([10, 20, null, 6]);
  });

  it('5253: kola ayrılan hatalı hedeften bir kez düşülür; çubukta ayrı yer tutar', () => {
    // 40 parçalık iş, 30 sağlam, 2 hatalı kola ayrıldı: sunucunun hedefi 38, kalanı 8'dir.
    const a = { hedef: 38, biten: 30, hatali: 2, kalan: 8 };
    expect(girenAdet(a, 8)).toBe(40);
    expect([cubukToplami(a), cubukToplami({ ...a, biten: 38, kalan: 0 }), cubukToplami({ hedef: 40, biten: 30, hatali: 2, kalan: 8 })]).toEqual([40, 40, 40]);
  });

  it('Giren\'in girdisi önceki adımın parçası, yoksa kartın malzemesi, yoksa hepsi; yan malzeme saymaz', () => {
    const [parca, cubuk, vida] = [{ malzemeId: 1, tasinan: true }, { malzemeId: 2, tasinan: false }, { malzemeId: 3, tasinan: false }];
    expect(parcaGirdileri([parca, vida], 3)).toEqual([parca]);
    expect(parcaGirdileri([vida, cubuk], 2)).toEqual([cubuk]);
    expect(parcaGirdileri([vida, cubuk], 9)).toEqual([vida, cubuk]);
  });

  it('kartın satırı: başka emrin satırı ve kartın lotu olmayan satır gönderilmez; lotsuz kartta emrin satırları', () => {
    const s = [{ uretimEmriId: 30, partiId: 7 }, { uretimEmriId: 30, partiId: 8 }, { uretimEmriId: 31, partiId: 7 }, { uretimEmriId: 30, partiId: null }];
    expect(kartinSatiri(s, 30, new Set([7]))).toEqual([s[0]]);
    expect(kartinSatiri(s, 30, null)).toEqual([s[0], s[1], s[3]]);
  });

  const birimi = (malzemeId: number, kod: string | null) => (kod === 'ORN-1' ? 'adet' : ({ 901: 'adet', 902: 'kg' } as Record<number, string>)[malzemeId] ?? null);
  const olcu = olcuBul(birimi, [{ malzemeId: 901, statuId: 5, birAdet: 0.0175 }, { malzemeId: 901, statuId: 6, birAdet: 1 }]);
  it('gelen miktar malzemenin birimiyle; birimler karışık ya da bilinmiyorsa toplanmaz', () => {
    const t = (miktar: string, malzemeId = 901) => ({ miktar, malzemeId });
    expect(gelenMetni([t('12.000'), t('8.000')], olcu)).toBe('20 adet');
    expect(gelenMetni([t('2.500', 902)], olcu)).toBe('2,5 kg');
    expect(gelenMetni([t('2.500', 77)], olcu)).toBe('2,5');
    expect(gelenMetni([t('2.500', 902), t('8')], olcu)).toBe('2 teslim');
  });

  it('5430: çubuktan kesilen ara adım parçası çubukla değil parçayla yazılır; payı bilinmeyen işlenmiş çubuk adet sayılmaz', () => {
    const x = (miktar: string, ek: { statuId?: number | null; birAdet?: number } = {}) => ({ miktar, malzemeId: 901, kod: null, ...ek });
    expect(olcu(x('1.75', { statuId: 5 }))).toEqual({ birAdet: 0.0175 });
    expect([gelenMetni([x('1.75', { statuId: 5 })], olcu), gelenMetni([x('0.875', { birAdet: 0.0175 }), x('4', { statuId: 6 })], olcu)]).toEqual(['100 adet', '54 adet']);
    expect([adetToplami([x('0.438', { statuId: 5 }), x('2')], olcu), adetToplami([x('0.438', { statuId: 9 })], olcu)]).toEqual([27, null]);
    expect(gelenMetni([x('0.438', { statuId: 9 }), x('2')], olcu)).toBe('2 teslim');
    expect(yerMetni([{ miktar: '1.75', yolda: '0.438', birim: 'adet', birAdet: 0.0175 }, { miktar: '2', yolda: '0', birim: 'adet' }])).toEqual({ burada: '77 adet', yolda: '25 adet' });
  });

  it('rotadaki parça: aynı birim tek sayı, başka birim ayrı; gönderilen pay yoldadır, burada sayılmaz; yer yoksa yazılmaz', () => {
    const y = (miktar: string, birim: string | null = 'adet', yolda = '0') => ({ miktar, birim, yolda });
    expect(yerMetni([y('7'), y('4.000')])).toEqual({ burada: '11 adet', yolda: null });
    expect(yerMetni([y('2.5', 'kg'), y('4')])).toEqual({ burada: '2,5 kg, 4 adet', yolda: null });
    expect(yerMetni([y('20.000', 'adet', '20.000')])).toEqual({ burada: null, yolda: '20 adet' });
    expect(yerMetni([y('12', 'adet', '5'), y('8', 'adet', '8')])).toEqual({ burada: '7 adet', yolda: '13 adet' });
    expect([yerMetni([]), yerMetni([y('0')])]).toEqual([{ burada: null, yolda: null }, { burada: null, yolda: null }]);
  });

  it('çıkan adet: artan çubuk (kg) katılmaz; hiçbiri adet değilse ya da birimi bilinmeyen varsa bilinmez', () => {
    const x = (miktar: string, malzemeId = 901, kod: string | null = null) => ({ miktar, malzemeId, kod });
    expect([adetToplami([], olcu), adetToplami([x('8'), x('3', 5, 'ORN-1'), x('2.5', 902)], olcu)]).toEqual([0, 11]);
    expect([adetToplami([x('2.5', 902)], olcu), adetToplami([x('8'), x('1', 77)], olcu)]).toEqual([null, null]);
  });

  it('terminal adresi adımı ve varsa kartı taşır', () => {
    expect(terminalAdresi(30, 2, 12)).toBe('/uretim-terminali?emir=30&is=2&kart=12');
    expect(terminalAdresi(30, 2, null)).toBe('/uretim-terminali?emir=30&is=2');
  });

  it('ekranı kim görür: emri gelen kart; depocunun alacağı kart ve adıma bağlanmamış teslim bugünkü ekranda kalır', () => {
    const kart = (ek: object) => ({ tur: 'malzeme', malzeme: { id: 1 }, parti: null, yerler: [], kartEmri: emir([adim(2)]), anaEylem: 'isi-ac', ...ek }) as unknown as OkutCozCevabi;
    const ts = (ek: object) => ({ tur: 'teslim', kod: 'TS:1', eylem: 'teslim-al', adim: { opNo: 20, isEmriId: 2 }, kartEmri: emir([adim(2)]), ...ek }) as unknown as OkutCozCevabi;
    expect([kart({}), kart({ kartEmri: undefined }), kart({ anaEylem: 'teslim-et', yerler: [{}] }), kart({ anaEylem: 'teslim-et' })].map(kartEkraniMi)).toEqual([true, false, false, true]);
    expect([ts({}), ts({ adim: null }), ts({ adim: null, eylem: 'isi-ac' }), ts({ kartEmri: undefined })].map(kartEkraniMi)).toEqual([true, false, true, false]);
  });
});
