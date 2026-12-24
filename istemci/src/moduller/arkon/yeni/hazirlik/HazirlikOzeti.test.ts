import { describe, expect, it } from 'vitest';
import type { HazirlikSatiri } from '../operator/HazirlikListesi.tsx';
import {
  MADDE_SUTUNLARI, SUTUNLAR, emirAdedi, emirHucresi, enKotuIlkParca, gizliOku, gizliYazi, hucreOzeti, ilkParcaDurumu, kisiBilgisi, makineEtiketi, makineMetni, ozelSutunMu,
  planBilgisi, sonKisiSorgusu, sonKisiler, varsayilanGizli,
} from './HazirlikOzeti.ts';

const satir = (madde: HazirlikSatiri['madde'], hal: HazirlikSatiri['hal'], uyarir: boolean, isEmriDuzeyi = true): HazirlikSatiri =>
  ({ madde, hal, uyarir, etki: null, terminalde: true, isEmriDuzeyi, muafTutulur: false, muaf: null });
const sutun = (a: string) => MADDE_SUTUNLARI.find((s) => s.anahtar === a)!;

describe('3816 hazırlık özeti', () => {
  it('her madde tek sütunda; yayın maddesi Paket sütunundadır', () => {
    const l = MADDE_SUTUNLARI.flatMap((s) => s.maddeler);
    expect(new Set(l).size).toBe(l.length);
    expect(l).not.toContain('yayin');
  });

  it('hücre sütunun maddelerinin en kötüsü: durduran eksik uyarıdan, uyarı tamamdan ağır', () => {
    const takim = sutun('takim');
    expect(hucreOzeti([satir('takim-omru', 'tamam', true), satir('takim-hazirla', 'eksik', true)], takim, true)).toMatchObject({ durum: 'uyari', madde: 'takim-hazirla' });
    expect(hucreOzeti([satir('cnc', 'eksik', false)], sutun('nc'), true).durum).toBe('durur');
    expect(hucreOzeti([satir('takim-omru', 'gerekmez', true)], takim, true).durum).toBe('gerekmez');
  });

  it('okunamayan özet "Okunmadı", okunurken ve maddesiz işte boş (Eksik ya da Tamam uydurulmaz)', () => {
    expect(hucreOzeti(null, sutun('rota'), true).durum).toBe('okunmadi');
    expect(hucreOzeti(null, sutun('rota'), false).durum).toBe('yok');
    expect(hucreOzeti([satir('cnc', 'tamam', false)], sutun('rota'), true).durum).toBe('yok');
  });

  it('emir geneli madde işaretlenir (operasyon satırında "emirle aynı")', () => {
    expect(hucreOzeti([satir('rota', 'tamam', true, false)], sutun('rota'), true).emirDuzeyi).toBe(true);
    expect(hucreOzeti([satir('cnc', 'tamam', false, true)], sutun('nc'), true).emirDuzeyi).toBe(false);
  });

  it('emir hücresi operasyonların en kötüsü ve sorunlu operasyon sayısı; ilk sorunlu operasyonun sırası', () => {
    const nc = sutun('nc');
    const o = emirHucresi([
      hucreOzeti([satir('cnc', 'tamam', false)], nc, true),
      hucreOzeti([satir('cnc', 'eksik', false)], nc, true),
      hucreOzeti([satir('cnc', 'eksik', false)], nc, true),
    ]);
    expect(o).toMatchObject({ durum: 'durur', sorunlu: 2, ilk: 1 });
    expect(emirHucresi([])).toMatchObject({ durum: 'yok', sorunlu: 0, ilk: null });
    // Durduran eksik uyarıdan ağırdır: sıraları değişirse emir satırı "Uyarı" der.
    const uyari = hucreOzeti([satir('takim-omru', 'eksik', true)], sutun('takim'), true);
    const durur = hucreOzeti([satir('cnc', 'eksik', false)], nc, true);
    expect(emirHucresi([uyari, durur]).durum).toBe('durur');
    expect(emirHucresi([durur, uyari]).durum).toBe('durur');
  });

  it('3820: sütun seçimi saklanır; bozuk ya da yok ise varsayılan, bilinmeyen anahtar atılır; madde sütunları tabloda', () => {
    const ozel = SUTUNLAR.filter((s) => s.anahtar.startsWith('op:')).map((s) => s.anahtar);
    // 4487 T11: varsayılan tabloda seçilebilir sütunlardan yalnız Makine görünür (sabit sütunlarla birlikte 6 sütun).
    expect(SUTUNLAR.filter((s) => !varsayilanGizli().has(s.anahtar)).map((s) => s.anahtar)).toEqual(['makine']);
    expect(gizliOku(null)).toEqual(varsayilanGizli());
    expect(gizliOku('{bozuk')).toEqual(varsayilanGizli());
    expect([...gizliOku('["~3962","kisi","yok-boyle"]')]).toEqual(['kisi']);
    expect([...gizliOku('["~3962"]')]).toEqual([]);
    expect([...gizliYazi(new Set(['kisi']))].length).toBeGreaterThan(0);
    expect(gizliOku(gizliYazi(new Set(['kisi'])))).toEqual(new Set(['kisi']));
    for (const m of MADDE_SUTUNLARI) expect(SUTUNLAR.some((s) => s.anahtar === m.anahtar)).toBe(true);
    // 3962 öncesi saklanan seçim (işaretsiz): operasyona özgü 15 sütun gizli kalır, öteki seçim aynen.
    expect(ozel).toHaveLength(15);
    expect([...gizliOku('["kisi"]')].sort()).toEqual(['kisi', ...ozel].sort());
  });

  it('3962: operasyona özgü maddeler birer sütun, varsayılanda gizli; başlıklar benzersiz', () => {
    const ozel = MADDE_SUTUNLARI.filter((s) => s.anahtar.startsWith('op:'));
    expect(ozel.map((s) => s.maddeler)).toEqual(ozel.map((s) => [s.anahtar.slice(3)]));
    for (const s of ozel) expect(varsayilanGizli().has(s.anahtar as never)).toBe(true);
    expect(new Set(SUTUNLAR.map((s) => s.baslik)).size).toBe(SUTUNLAR.length);
    expect(ozelSutunMu('op:ayna')).toBe(true);
    expect(ozelSutunMu('rota')).toBe(false);
  });

  it('3820: plan bilgisi kişi adını ve başlangıcı okur; plan bitişi termin gününden sonraysa risk', () => {
    const p = { due: '2026-12-01', tmi: { plan: { canli: true, kaynak: { tur: 'kisi', id: 4, ad: 'ORN Kişi' } }, planSaati: { baslangic: '2026-11-30T08:00:00', bitis: '2026-12-01T22:00:00' } } };
    expect(planBilgisi(p)).toMatchObject({ kisi: 'ORN Kişi', kisiPlani: true, terminRiski: false });
    expect(planBilgisi({ ...p, tmi: { ...p.tmi, planSaati: { baslangic: '2026-12-01T20:00:00', bitis: '2026-12-02T03:00:00' } } }).terminRiski).toBe(true);
    // Makine kaynağında kişi yok; adı gelmemiş kişi kaynağı "kişi planı" bilinir ama ad uydurulmaz.
    expect(planBilgisi({ tmi: { plan: { kaynak: { tur: 'makine' } } } })).toMatchObject({ kisi: null, kisiPlani: false, baslangic: null, terminRiski: false });
    expect(planBilgisi({ tmi: { plan: { kaynak: { tur: 'kisi' } } } })).toMatchObject({ kisi: null, kisiPlani: true });
    expect(planBilgisi({ due: '', tmi: { planSaati: { baslangic: 'x', bitis: 'y' } } })).toMatchObject({ baslangic: null, bitis: null, terminRiski: false });
  });

  it('3820: ilk parça kararı Kalite Merkezi’nden; karar yoksa yalnız istenen işte "bekliyor"; emirde en kötüsü', () => {
    expect(ilkParcaDurumu({ tmi: { ilkParcaGerekli: true } }, null)).toBe('bekliyor');
    expect(ilkParcaDurumu({ tmi: {} }, null)).toBeNull();
    expect(ilkParcaDurumu({ tmi: { ilkParcaGerekli: true } }, 'onay')).toBe('onay');
    expect(enKotuIlkParca(['onay', null, 'bekliyor'])).toBe('bekliyor');
    expect(enKotuIlkParca(['bekliyor', 'ret', 'onay'])).toBe('ret');
    expect(enKotuIlkParca([null, null])).toBeNull();
  });

  it('4386 makine adı: plan makinesi, yoksa istasyon adı, o da yoksa kod; tesiste olmayan kod kendisi kalır', () => {
    const tesis = { sts: [{ id: 'ORN-IST', name: 'ORN tezgah' }], mcs: [{ id: 'ORN-M1', name: 'ORN makine bir' }] };
    expect(makineEtiketi({ machine: 'ORN-IST', mc: 'ORN-M1' }, tesis)).toEqual({ ad: 'ORN makine bir', kod: 'ORN-M1' });
    expect(makineEtiketi({ machine: 'ORN-IST', mc: null }, tesis)).toEqual({ ad: 'ORN tezgah', kod: 'ORN-IST' });
    expect(makineEtiketi({ machine: 'ORN-IST', mc: 'ORN-YOK' }, tesis)).toEqual({ ad: 'ORN tezgah', kod: 'ORN-IST' });
    expect(makineEtiketi({ machine: 'ORN-BILINMEZ' }, tesis)).toEqual({ ad: null, kod: 'ORN-BILINMEZ' });
    expect(makineEtiketi({ machine: 'ORN-IST2', mc: 'ORN-M9' }, { sts: [], mcs: [] })).toEqual({ ad: null, kod: 'ORN-M9' });
    expect(makineEtiketi({}, { sts: [], mcs: [] })).toEqual({ ad: null, kod: '' });
    expect(makineMetni({ ad: 'ORN tezgah', kod: 'ORN-IST' })).toBe('ORN tezgah ORN-IST');
    expect(makineMetni({ ad: null, kod: 'ORN-BILINMEZ' })).toBe('ORN-BILINMEZ');
  });

  it('4386 kişi kaynağı: plan > atama > terminalde son kişi > yok; pakette en geç kayıt kazanır', () => {
    const son = sonKisiler([
      { pkgId: 'p1', userName: 'ORN Bir', at: 10 }, { pkgId: 'p1', userName: 'ORN İki', at: 30 }, { pkgId: 'p1', userName: 'ORN Üç', at: 20 },
      { pkgId: 'p2', userName: null, at: 40 }, { pkgId: null, userName: 'ORN Dört', at: 50 },
    ]);
    expect(son.get('p1')).toEqual({ ad: 'ORN İki', at: 30 });
    expect(son.has('p2')).toBe(false);
    const atanmis = { tmi: { yer: { tur: 'kisi', id: 4, ad: 'ORN Atanan' } } };
    expect(kisiBilgisi(atanmis, { kisi: 'ORN Planlı' }, son.get('p1'))).toEqual({ ad: 'ORN Planlı', kaynak: 'plan' });
    expect(kisiBilgisi(atanmis, { kisi: null }, son.get('p1'))).toEqual({ ad: 'ORN Atanan', kaynak: 'atama' });
    expect(kisiBilgisi({ tmi: { yer: { tur: 'makine', id: 2 } } }, { kisi: null }, son.get('p1'))).toEqual({ ad: 'ORN İki', kaynak: 'terminal', at: 30 });
    // Adı gelmemiş atama (sunucu okuyamadı) kişi uydurmaz; terminale düşer.
    expect(kisiBilgisi({ tmi: { yer: { tur: 'kisi', id: 4 } } }, { kisi: null }, undefined)).toBeNull();
    expect(kisiBilgisi({}, { kisi: null }, undefined)).toBeNull();
  });

  it('4386 sütun sırası: Makine, Kişi, Üretim emirden hemen sonra; Rota ve Çizim ardından', () => {
    expect(SUTUNLAR.slice(0, 5).map((s) => s.anahtar)).toEqual(['makine', 'kisi', 'uretim', 'rota', 'cizim']);
    expect(SUTUNLAR.filter((s) => s.anahtar === 'uretim')).toHaveLength(1);
  });

  it('4386 emir adedi: hedef paketlerden; biten son paketli operasyonun sağlamı (ters sırada önceki sayılmaz); hurda toplam; sonuç yoksa null', () => {
    const op = (target: number | null, sonuc: { good: number; scrap: number } | null, paketli = true) => ({ paket: paketli ? { target } : null, sonuc });
    expect(emirAdedi([op(52, { good: 52, scrap: 2 }), op(52, { good: 12, scrap: 1 }), op(null, null, false)])).toEqual({ hedef: 52, biten: 12, hurda: 3 });
    // Ters sıra: ilk operasyon sayılmadan sonraki sayım yaptı; biten sonuncudan.
    expect(emirAdedi([op(40, null), op(40, { good: 5, scrap: 0 })])).toEqual({ hedef: 40, biten: 5, hurda: 0 });
    // Önceki operasyon üretti, son başlamadı: 0 bitti (sonuç var); hiç sonuç yoksa null.
    expect(emirAdedi([op(40, { good: 30, scrap: 0 }), op(40, null)])).toEqual({ hedef: 40, biten: 0, hurda: 0 });
    expect(emirAdedi([op(40, null), op(40, null)])).toEqual({ hedef: 40, biten: null, hurda: 0 });
    // Boş veri: hedef yoksa null, paketsiz emir sıfır uydurmaz.
    expect(emirAdedi([op(null, null), op(0, null)])).toEqual({ hedef: null, biten: null, hurda: 0 });
    expect(emirAdedi([op(null, null, false)])).toEqual({ hedef: null, biten: null, hurda: 0 });
    expect(emirAdedi([op(30, null), op(52, null)]).hedef).toBe(52);
  });

  it('4386 terminal kişileri artımlı: açılışta 14 gün, sonra yalnız son okumadan beri; değişiklik yoksa aynı harita', () => {
    const simdi = 1_700_000_000_000;
    expect(sonKisiSorgusu(null, simdi)).toEqual({ from: simdi - 14 * 864e5, limit: 20000 });
    expect(sonKisiSorgusu(simdi - 2000, simdi)).toEqual({ from: simdi - 2000 - 5 * 60_000, limit: 2000 });
    const ilk = sonKisiler([{ pkgId: 'p1', userName: 'ORN Bir', at: 10 }]);
    expect(sonKisiler([{ pkgId: 'p1', userName: 'ORN Bir', at: 10 }, { pkgId: 'p1', userName: 'ORN Eski', at: 5 }], ilk)).toBe(ilk);
    const yeni = sonKisiler([{ pkgId: 'p2', userName: 'ORN İki', at: 20 }, { pkgId: 'p1', userName: 'ORN Üç', at: 30 }], ilk);
    expect(yeni).not.toBe(ilk);
    expect([...yeni]).toEqual([['p1', { ad: 'ORN Üç', at: 30 }], ['p2', { ad: 'ORN İki', at: 20 }]]);
    expect(ilk.get('p1')).toEqual({ ad: 'ORN Bir', at: 10 });
  });
});
