import { describe, expect, it } from 'vitest';
import { IKINCI_MENULER, SAYFALAR } from '#paylasilan/sayfalar.ts';
import { rolunIslemleri } from '../../../../araclar/yetki-beklentisi.ts';
import { ayarEkranlari, gorunenAyarEkranlari } from '../../ortak/rota/ayar-ekranlari.ts';
import { BOLUMLER, ESKI_SEKMELER, adrestekiSecim, ekranYeri, gorunenBolumler, panelGorunur, secimSorgusu, yerlestir, type Konu } from './yerlesim.ts';

const KONULAR = BOLUMLER.flatMap((b) => b.konular.map((k) => ({ ...k, bolum: b.anahtar })));
const adlar = (k: Konu): string[] => [...(k.ana === undefined ? [] : [k.ana]), ...(k.ayarlar ?? []), ...(k.ileri ?? [])];
const TAM = yerlestir([], ayarEkranlari);

// Her ayar tanımının yeri olduğunu sunucudaki test denetler (sunucu/moduller/ayarlar/yerlesim.test.ts): tanımlar istemci paketine girmez.
describe('ayar yerleşimi', () => {
  it('modüllerin bildirdiği her ayar ekranının bir konusu, ekran bekleyen her konunun ekranı vardır', () => {
    expect(ayarEkranlari.filter((e) => ekranYeri(e.anahtar) === null).map((e) => e.anahtar)).toEqual([]);
    expect(KONULAR.flatMap((k) => k.ekran ?? []).filter((e) => !ayarEkranlari.some((x) => x.anahtar === e))).toEqual([]);
  });

  it('5364 K7: Kalite Merkezi ayarı kalite kaydını okuyamayan ayar yazarında hata yerine hiç görünmez', () => {
    const kalite = KONULAR.filter((k) => ['kalite-aql', 'kalite-ortak-baslik'].includes(k.anahtar));
    expect(kalite.map((k) => k.bolum)).toEqual(['kalite', 'kalite']);
    const gorur = (islemler: readonly string[]) => kalite.map((k) => panelGorunur(k, islemler, ayarEkranlari));
    expect([gorur(['ayarlar.yaz', 'kalite-merkezi.oku']), gorur(['ayarlar.yaz']), gorur(['kalite-merkezi.oku'])]).toEqual([[true, true], [false, false], [false, false]]);
    const sayisi = (islemler: readonly string[]) => gorunenAyarEkranlari(ayarEkranlari, islemler).filter((e) => e.anahtar.startsWith('kalite-')).length;
    expect([sayisi(['ayarlar.yaz', 'kalite-merkezi.oku']), sayisi(['ayarlar.yaz'])]).toEqual([2, 0]);
  });

  it('menü maddesini en az bir konuyu gören görür: liste konuların işlemleriyle aynıdır, sayfanın kapısı genişlemez', () => {
    const menu = IKINCI_MENULER.find((m) => m.kok === '/ayarlar');
    const [madde, ...otekiler] = (menu?.gruplar ?? []).flatMap((g): readonly { islem: string; veya?: readonly string[] }[] => g.maddeler);
    expect(otekiler).toEqual([]);
    const konuIslemleri = KONULAR.flatMap((k): readonly string[] => {
      if (k.ekran !== undefined) return ayarEkranlari.filter((e) => e.anahtar === k.ekran).flatMap((e) => [e.islem, ...(e.veya ?? [])]);
      return k.panel === undefined ? k.islem ?? [] : k.islem ?? ['ayarlar.yaz'];
    });
    expect([madde?.islem, ...(madde?.veya ?? [])].sort()).toEqual([...new Set(['ayarlar.yaz', ...konuIslemleri])].sort());
    const sayfa = SAYFALAR.find((x) => x.yol === '/ayarlar');
    expect(sayfa).not.toHaveProperty('veya');
    expect(sayfa?.islem).toBe('sayfa.ayarlar');
  });
});

// Beklenen konular eski sayfanın sekme koşullarından elle yazıldı (Test T-3): haritadan türetilse kendini doğrulardı.
describe('kim neyi görür', () => {
  const gorunen = (...islemler: string[]) => gorunenBolumler(TAM.bolumler, islemler, ayarEkranlari).flatMap((b) => b.konular.map((k) => k.anahtar));

  it.each([
    [['satin-alma.ayar'], ['teklif-isteme-formu', 'siparis-emri-formu', 'talep-kategorileri', 'basamaklar']],
    [['kisiler.rol-yonet'], ['roller', 'kisiler']],
    [['oturum.ortak-cihaz'], ['cihazlar']],
    [['ayarlar.yedek-indir'], ['yedekler']],
    [['ayarlar.veri-temizle'], ['temizlik', 'eski-kayitlar']],
    [['ayarlar.guncelleme-yukle'], ['guncelleme']],
    [['bildirim.eposta-yonet'], ['eposta']],
    [['saglik.ayrinti-oku'], ['hazirlik']],
    [['finans.oran-yaz'], ['finans-ayarlari']],
    [['stok.raf-yaz'], ['raf']],
    [['guvenlik.oku'], ['mesai']],
    [['sayfa.ayarlar'], []],
    [[], []],
  ])('%j yalnız %j görür', (islemler, beklenen) => { expect(gorunen(...islemler)).toEqual(beklenen); });

  // 5587: role sonradan eklenen işlem sayfada sessizce yeni konu açmasın.
  it('Satın Alma Müdürü rolünün bütün işlemleriyle yalnız altı konu görür', () => {
    const islemler = rolunIslemleri('satin_alma_muduru');
    expect(islemler).toContain('sayfa.ayarlar');
    expect(gorunen(...islemler)).toEqual(['teklif-isteme-formu', 'siparis-emri-formu', 'sirket-formlari', 'malzeme-katalogu', 'talep-kategorileri', 'basamaklar']);
  });

  it('ayar yazarı her ayar konusunu görür; güvenlik, yetki, cihaz ve bakım işleri kendi yetkisini ister', () => {
    const g = gorunen('ayarlar.yaz');
    for (const k of ['engeller', 'mesai', 'roller', 'kisiler', 'cihazlar', 'yedekler', 'guncelleme', 'temizlik', 'eski-kayitlar', 'hazirlik', 'basamaklar', 'malzeme-katalogu', 'finans-ayarlari', 'nedenler']) expect(g).not.toContain(k);
    const ayarli = KONULAR.filter((k) => adlar(k).length > 0 || k.paneldeki !== undefined).map((k) => k.anahtar).filter((k) => !['engeller', 'mesai'].includes(k));
    expect(ayarli.filter((k) => !g.includes(k))).toEqual([]);
  });
});

describe('adresteki yer', () => {
  const coz = (sorgu: string) => adrestekiSecim(new URLSearchParams(sorgu), TAM);
  const konusu = (bolum: string | null, konu: string | null) => BOLUMLER.find((b) => b.anahtar === bolum)?.konular.some((k) => k.anahtar === konu) === true;

  // Eski sayfanın sekmeleri (main e09f1ea2 SEKMELER): bağlantı, bildirim ve yer imlerinde yaşar.
  it.each(['genel', 'gorunum', 'sayfalar', 'onay', 'firma', 'numara', 'formlar', 'baglanti', 'eposta', 'moduller', 'guncelleme', 'yedek', 'temizlik', 'eski-kayitlar', 'cihazlar'])('eski ?sekme=%s var olan bir yeri açar', (sekme) => {
    expect(Object.keys(ESKI_SEKMELER)).toContain(sekme);
    const s = coz(`sekme=${sekme}`);
    expect(s.eski).toBe(true);
    expect(BOLUMLER.some((b) => b.anahtar === s.bolum)).toBe(true);
    if (s.konu !== null) expect(konusu(s.bolum, s.konu)).toBe(true);
  });

  it('eski ?sekme=moduller&modul= her modül ekranının kendi konusunu açar', () => {
    for (const e of ayarEkranlari) {
      const s = coz(`sekme=moduller&modul=${e.anahtar}`);
      expect(KONULAR.find((k) => k.anahtar === s.konu && k.bolum === s.bolum)?.ekran, e.anahtar).toBe(e.anahtar);
    }
  });

  it('bilinmeyen ayar, bölüm ve sekme uydurulmaz', () => {
    expect(coz('ayar=yok.boyle')).toEqual({ bolum: null, konu: null, ayar: 'yok.boyle', eski: false });
    expect(coz('sekme=constructor')).toEqual({ bolum: null, konu: null, ayar: null, eski: true });
    expect(coz('')).toEqual({ bolum: null, konu: null, ayar: null, eski: false });
  });

  it('bölümü bilinen adreste `sekme` o konunun ekranınındır; seçim sorguya yazılıp geri okunur', () => {
    expect(coz('bolum=finans&konu=finans-ayarlari&sekme=onay')).toMatchObject({ bolum: 'finans', konu: 'finans-ayarlari', eski: false });
    for (const s of [{ bolum: 'onay', konu: null, ayar: null }, { bolum: 'onay', konu: 'dort-goz', ayar: null }]) expect(coz(new URLSearchParams(secimSorgusu(s)).toString())).toMatchObject(s);
    expect(secimSorgusu({ bolum: null })).toEqual({});
  });
});
