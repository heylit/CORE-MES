import assert from 'node:assert/strict';
import { before } from 'node:test';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { GunPlaniCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { DepoCikisCevabi, DepoGonderimBilgisi, DepoGonderimGovdesi, IslerCevabi, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { fasonIkiAdimOrtami, PAROLA, type Cevap } from './fason-iki-adim-ortak.test.ts';

export type Hata = { mesaj?: string; alan?: string };
export type Gonderim = Omit<DepoGonderimGovdesi, 'tasima' | 'eylem'> & Partial<Pick<DepoGonderimGovdesi, 'tasima' | 'eylem'>>;
export interface Yuk { birak: string; firmaId: number; noktaId: number; satirlar: () => Promise<IsSatiri[]>; giden: () => Promise<number>; depoda: () => Promise<number>; emirId: number | null; isEmriId: number | null; ekle: ((adet: number) => Promise<void>) | null }

// 5416: depodan gönderim testlerinin ortağı (kendi testi yoktur): üç tür yük, plan ve onay gerçek uçlarla kurulur. describe içinde çağrılır.
export function depoGonderimOrtami() {
  const {
    o, istek, cerezler, kisiEkle, yeniSayi, makineKur, adim, kullanici, ilkParcaOnay, terminal, fason, fasonFirmaKur, fasonKabulu, adimaSiparis, hizmetSiparisi, karantina, revizyon, surenEmir, bakiye, cikisYap, degerler,
  } = fasonIkiAdimOrtami();
  let yoneticiId = 0, urunNo = 0, projeId = 0, arac = 0, arac2 = 0, sofor = 0, gunNo = 0;
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const say = async (sql: string, p: unknown[] = []): Promise<number> => Number((await o().sahip.tek<{ n: string }>(sql, p))!.n);
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const red = (c: Cevap, durum: number, ileti: RegExp): void => { assert.equal(c.durum, durum, JSON.stringify(c.govde)); assert.match((c.govde as Hata).mesaj ?? '', ileti); };
  const bugun = (): string => tesisGunu(Date.now()); // saat-serbest: iş tarihi sunucunun gerçek gününe göre denetlenir
  const yeniGun = (): string => { gunNo += 1; return tesisGunu(Date.now() + gunNo * 86_400_000); }; // saat-serbest: plan günü geçmişte olamaz

  before(async () => {
    let app;
    ({ yoneticiId, urunNo, denemeProjeId: projeId, app } = degerler());
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', headers: { [ISTEK_KIMLIGI_BASLIGI]: 'x' }, payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
    await kisiEkle('sevkiyatci', 'sevkiyat');
    await rol('cikisci', ['sayfa.stok', 'stok.oku', 'stok.cikis']);
    for (const ad of ['Deneme Araç 1', 'Deneme Araç 2']) {
      const id = await tek("INSERT INTO sevkiyat_araci (ad, tur, plaka, kapasite_kilogram, kapasite_palet, musait_baslangic, musait_bitis) VALUES ($1, 'kamyonet', '00 ORN ' || right($1, 1), 1000, 4, '08:00', '18:00') RETURNING id", [ad]);
      if (arac === 0) arac = id; else arac2 = id;
    }
    await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('Deneme Fabrika', 'fabrika', 39.90, 32.70) RETURNING id");
    sofor = await tek("INSERT INTO kisi (ad) VALUES ('Deneme Şoför') RETURNING id");
    await karantina();
  });

  const rol = async (ad: string, islemler: string[]) => {
    const id = await tek('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`rol_${ad}`]);
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [id, islemler]);
    await kisiEkle(ad, `rol_${ad}`);
  };

  const isler = async (): Promise<IsSatiri[]> => tamam(await istek<IslerCevabi>('depo', 'GET', '/stok/isler')).satirlar;
  const kalem = async (id: number) => (await o().sahip.tek<{ tasima: string | null; is: number | null; cikti: boolean; geri: boolean; arac: number | null; sofor: number | null; adet: string | null; yer: string | null }>(
    'SELECT tasima, is_id AS "is", depo_zamani IS NOT NULL AS cikti, cikis_geri_alindi IS NOT NULL AS geri, cikis_arac_id AS arac, cikis_sofor_kisi_id AS sofor, adet::text AS adet, son_yazan_yer AS yer FROM sevkiyat_bekleyen WHERE id = $1', [id]))!;
  const isi = async (id: number) => (await o().sahip.tek<{ durum: string; iptal: boolean }>('SELECT durum, iptal_edildi IS NOT NULL AS iptal FROM sevkiyat_isi WHERE id = $1', [id]))!;
  const gonder = (g: Gonderim, ad = 'depo') => istek<DepoCikisCevabi & Hata>(ad, 'POST', '/stok/depo-gonderim', { tasima: 'biz', eylem: 'gonder', ...g });
  const bilgi = async (g: { birak?: string; kalemId?: number }) => tamam(await istek<DepoGonderimBilgisi>('depo', 'GET', `/stok/depo-gonderim?${g.birak === undefined ? `kalemId=${String(g.kalemId)}` : `birak=${g.birak}`}`));
  const geriAl = (kalemId: number) => istek<Hata>('yonetici', 'POST', `/stok/depo-sevk/${String(kalemId)}/geri-al`);
  const birak = async (anahtar: string, tasima: 'biz' | 'firma') => tamam(await istek<{ kalemIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima })).kalemIdleri[0]!;
  const bosIs = () => say(`SELECT count(*) AS n FROM sevkiyat_isi i WHERE i.iptal_edildi IS NULL AND NOT EXISTS (SELECT 1 FROM sevkiyat_bekleyen b WHERE b.is_id = i.id AND b.kaldirildi IS NULL)`);
  const izi = async () => ({
    hareket: await say('SELECT count(*) AS n FROM stok_hareketi'), kalem: await say('SELECT count(*) AS n FROM sevkiyat_bekleyen'), is: await say('SELECT count(*) AS n FROM sevkiyat_isi WHERE iptal_edildi IS NULL'),
    durum: await o().sahip.sorgu('SELECT id, tasima, is_id, adet::text, depo_zamani, serbest_zamani, son_yazan_zamani FROM sevkiyat_bekleyen ORDER BY id'), plan: await o().sahip.sorgu('SELECT id, surum FROM sevkiyat_plani ORDER BY id'),
  });
  const nokta = (firmaId: number, tur = 'fason') => tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, $2, 39.95, 32.75, $3) RETURNING id", [`Deneme Nokta ${String(yeniSayi())}`, tur, firmaId]);

  // Kalemi işe çevirir ve günün aracına koyar; planlama ve onay gerçek uçlarla yapılır.
  // MESGUL "biraz sonra yeniden dene" demektir (cekirdek/hata.ts): duraklayan test makinesinde okuma bir kez yinelenir.
  // Yazma yinelenmez; ikinci MESGUL yine düşer.
  const planOku = async (gun: string): Promise<GunPlaniCevabi> => {
    const oku = () => istek<GunPlaniCevabi & { kod?: string }>('yonetici', 'GET', `/sevkiyat/planlar/${gun}`);
    const ilk = await oku();
    return tamam(ilk.durum === 503 && ilk.govde.kod === 'MESGUL' ? await oku() : ilk);
  };
  async function plana(kalemId: number, gun: string, aracId: number | null = arac): Promise<number> {
    const { isIdleri } = tamam(await istek<{ isIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/plana-al', { anahtarlar: [`kalem:${String(kalemId)}`], tarih: gun }));
    assert.equal(isIdleri.length, 1);
    if (aracId !== null) tamam(await istek('yonetici', 'POST', `/sevkiyat/planlar/${gun}/araca-ver`, { anahtarlar: [], isIdleri, aracId, amac: 'sure', surum: (await planOku(gun)).surum }));
    return isIdleri[0]!;
  }
  const planKomutu = async (gun: string, komut: 'onayla' | 'onayi-kaldir', aracId = arac) => istek<Hata>('yonetici', 'POST', `/sevkiyat/planlar/${gun}/araclar/${String(aracId)}/${komut}`, { surum: (await planOku(gun)).surum });
  // Teslim sonucu yalnız planın gününde yazılır: bugünkü planda her test kendi aracını ve şoförünü kullanır.
  const yeniArac = () => tek("INSERT INTO sevkiyat_araci (ad, tur, kapasite_kilogram, kapasite_palet, musait_baslangic, musait_bitis) VALUES ($1, 'kamyonet', 1000, 4, '08:00', '18:00') RETURNING id", [`Deneme Araç X${String(yeniSayi())}`]);
  async function onayla(gun: string, aracId = arac): Promise<void> {
    const sofor = await tek("INSERT INTO kisi (ad) VALUES ($1) RETURNING id", [`Deneme Şoför ${String(yeniSayi())}`]);
    await o().sahip.sorgu('UPDATE sevkiyat_plan_araci SET sofor_kisi_id = $1 WHERE arac_id = $2 AND plan_id = (SELECT id FROM sevkiyat_plani WHERE tarih = $3)', [sofor, aracId, gun]);
    tamam(await planKomutu(gun, 'onayla', aracId));
  }
  const duraklar = async (gun: string, aracId = arac): Promise<number[]> => (await planOku(gun)).rotalar.find((r) => r.aracId === aracId)?.ogeler.flatMap((x) => ('isId' in x ? [x.isId] : [])) ?? [];

  // ayni: aynı firmaya giden ikinci yük.
  async function fasonYuku(adet: number, ayni?: Pick<Yuk, 'firmaId' | 'noktaId'>): Promise<Yuk> {
    const firmaId = ayni?.firmaId ?? (await fasonFirmaKur(false)).firmaId;
    const noktaId = ayni?.noktaId ?? await nokta(firmaId);
    const e = await surenEmir(firmaId);
    await e.uret(adet);
    return {
      birak: `fason:${String(e.fasonIsEmriId)}`, firmaId, noktaId, emirId: e.id, isEmriId: e.fasonIsEmriId, ekle: e.uret,
      satirlar: async () => (await isler()).filter((s) => s.emir?.id === e.id && s.tur === 'fason'),
      giden: () => bakiye('k.kod', `FSN-${String(firmaId)}`, e.id), depoda: async () => await bakiye("'x'", 'x', e.id) - await bakiye('k.kod', `FSN-${String(firmaId)}`, e.id),
    };
  }
  // Biten emrin bırakılmamış ürün kalemi emir bitince açılmıştır.
  const urunKalemi = async (emirId: number) => `kalem:${String(await tek("SELECT id FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 AND kaynak = 'urun'", [emirId]))}`;
  // Adedi sayılmış, son adımı bitmemiş emir.
  async function surenUrunEmri(adet: number, siparisli = false): Promise<{ id: number; firmaId: number }> {
    const m = await makineKur();
    const { uretimEmriId: id } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo), isEmirleri: [adim(1, { tur: 'makine', id: m })],
    }));
    const firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`Deneme Alıcı ${String(yeniSayi())}`, yoneticiId]);
    if (siparisli) {
      const satir = await siparisSatiri(firmaId, urunNo, adet, 'uret');
      await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [id, satir]);
    }
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet })).durum, 200);
    await ilkParcaOnay(id);
    return { id, firmaId };
  }
  async function urunYuku(adet: number, siparisli = true): Promise<Yuk> {
    const { id, firmaId } = await surenUrunEmri(adet, siparisli);
    assert.equal((await terminal(id, 'bitir', {})).durum, 200);
    return {
      birak: await urunKalemi(id), firmaId, noktaId: await nokta(firmaId, 'musteri'), emirId: id, isEmriId: null, ekle: null,
      satirlar: async () => (await isler()).filter((s) => s.emir?.id === id), giden: () => sevkEdilen('h.uretim_emri_id', id), depoda: () => bakiye('k.tur', 'istasyon', id),
    };
  }
  const sevkEdilen = (sutun: 'h.uretim_emri_id' | 'h.malzeme_id', id: number) => say(
    `SELECT COALESCE(sum(h.miktar), 0) AS n FROM stok_hareketi h WHERE h.cikis_nedeni = 'sevk' AND ${sutun} = $1 AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [id]);
  async function siparisSatiri(firmaId: number, malzemeNo: number, adet: number, karsilama: 'uret' | 'stok'): Promise<number> {
    const siparis = await tek(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
      VALUES ($1, 'onayli', $2, current_date, current_date + 3, 20, $3, $3, now()) RETURNING id`, [`ORN-DG-${String(yeniSayi())}`, firmaId, yoneticiId]);
    return tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, $3, 100, $4) RETURNING id', [siparis, malzemeNo, adet, karsilama]);
  }
  // Kabul alanındaki stoklu kart.
  async function stokluKart(tur: 'ticari_mal' | 'mamul', adet: number): Promise<{ no: number; ad: string; konumId: number; partiId: number | null }> {
    const s = 9000 + yeniSayi();
    const ad = `Deneme mal ${String(s)}`;
    const { no } = (await o().sahip.tek<{ no: number }>(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
      VALUES ($1, $2, 'SF-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`, [`sf-dg-${String(s)}`, tur, s, JSON.stringify({ id: `sf-dg-${String(s)}`, com: { ad, birim: 'adet' } }), yoneticiId]))!;
    tamam(await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: no, miktar: String(adet) }] }));
    const b = (await o().sahip.tek<{ konumId: number; partiId: number | null }>('SELECT konum_id AS "konumId", parti_id AS "partiId" FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [no]))!;
    return { no, ad, ...b };
  }
  const elde = (malzemeNo: number) => say("SELECT COALESCE(sum(b.miktar), 0) AS n FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.tur <> 'fason'", [malzemeNo]);
  async function kalemYuku(adet: number): Promise<Yuk> {
    const m = await stokluKart('ticari_mal', adet);
    const firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`Deneme Alıcı ${String(yeniSayi())}`, yoneticiId]);
    const satir = await siparisSatiri(firmaId, m.no, adet, 'stok');
    return {
      birak: `siparis:${String(satir)}`, firmaId, noktaId: await nokta(firmaId, 'musteri'), emirId: null, isEmriId: null, ekle: null,
      satirlar: async () => (await isler()).filter((s) => s.tur === 'sevk' && s.malzeme?.includes(m.ad)), giden: () => sevkEdilen('h.malzeme_id', m.no), depoda: () => elde(m.no),
    };
  }

  const TURLER = [['fason', (adet: number) => fasonYuku(adet)], ['ürün', urunYuku], ['sipariş kalemi', kalemYuku]] as const;
  return {
    o, istek, kisiEkle, yeniSayi, terminal, fason, fasonFirmaKur, fasonKabulu, adimaSiparis, hizmetSiparisi, bakiye, cikisYap, TURLER, fasonYuku, urunYuku, kalemYuku, tek, say, tamam, red, bugun, yeniGun, rol, isler, kalem, isi, gonder, bilgi, geriAl, birak, bosIs, izi,
    nokta, planOku, plana, planKomutu, yeniArac, onayla, duraklar, urunKalemi, surenUrunEmri, sevkEdilen, siparisSatiri, stokluKart, elde, degerler: () => ({ yoneticiId, urunNo, projeId, arac, arac2, sofor }),
  };
}
