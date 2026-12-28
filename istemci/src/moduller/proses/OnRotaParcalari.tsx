import { useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { OnRotaCevabi, OnRotaListeCevabi, OnRotaYazmaCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { Dugme, useBildirim, useHucreDuzeni, useTelefon, type Sutun } from '../../ortak/arayuz/index.ts';
import { dosyaIndir, sablonYaz } from '../../ortak/excel/kitap.ts';
import type { ExcelTanimi } from '../../ortak/excel/kurallar.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { APARAT_ADI, DIS_TUR_ADI, OLCUM_ADI, ON_ROTA_DURUM, SINIF_ADI, TAKIM_ADI, TEMIN_ADI } from './on-rota.ts';
import { PARCA_SUTUNLARI, parcaGovdesi, parcaHatalari, parcaKapali, parcaOku, parcaTaslagi, parcaYaz, type ParcaTaslagi } from './on-rota-tablo.ts';

type Satir = OnRotaListeCevabi['onRotalar'][number];
type OnRota = OnRotaCevabi['onRota'];

// Üst tablo hücre içinde (4208 A): yazan için ham malzeme, ölçü, temin, üst başına miktar ve balon yerinde yazılır. Değişiklik ekranda
// birikir; Kaydet değişen her parçayı ayrı kaydeder (yeni toplu uç yok). Reddedilen parça taslakta kalır, öbürleri yazılır.
export function useParcaDuzeni({ tumu, satirlar, yazabilir, sutunlar }: {
  tumu: readonly Satir[]; satirlar: readonly Satir[]; yazabilir: boolean; sutunlar: readonly Sutun<Satir>[];
}): { sutunlar: Sutun<Satir>[]; cubuk: ReactNode; serit: (r: Satir) => 'hata' | null } {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const telefon = useTelefon();
  const [taslak, taslakYaz] = useState<ReadonlyMap<number, ParcaTaslagi>>(new Map());
  // Yazmaya başlandığı andaki satır: aynı alanları bu sırada başkası değiştirdiyse onun sürümüyle gidilir, sunucu reddeder.
  const [acilis, acilisYaz] = useState<ReadonlyMap<number, Satir>>(new Map());
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const [excel, excelYaz] = useState(false);
  const bul = (r: Satir) => taslak.get(r.id) ?? parcaTaslagi(r);
  const hatalar = useMemo(() => new Map(tumu.flatMap((r) => {
    const t = taslak.get(r.id);
    const h = t === undefined ? {} : parcaHatalari(t, r);
    return Object.keys(h).length === 0 ? [] : [[r.id, h] as const];
  })), [tumu, taslak]);
  // Değişmeyen değere dönen parça taslaktan düşer: sayaç yalnız gerçekten değişenleri sayar.
  const degisen = (r: Satir, s: string) => { const t = taslak.get(r.id); return t !== undefined && parcaOku(t, s) !== parcaOku(parcaTaslagi(r), s); };
  const degisenSayi = tumu.filter((r) => PARCA_SUTUNLARI.some((s) => degisen(r, s.anahtar))).length;
  const onayliDegisen = tumu.filter((r) => r.durum === 'onayli' && PARCA_SUTUNLARI.some((s) => degisen(r, s.anahtar))).length;
  const duzen = useHucreDuzeni<Satir>({
    satirlar, sutunlar: PARCA_SUTUNLARI, satirAnahtari: (r) => String(r.id), oku: (r, s) => parcaOku(bul(r), s), yazabilir, etiket: (r) => r.tanim,
    kapali: parcaKapali,
    yaz: (k, s, deger) => {
      const r = tumu.find((x) => String(x.id) === k);
      if (r === undefined) return;
      if (!taslak.has(r.id)) acilisYaz((m) => new Map(m).set(r.id, r));
      taslakYaz((m) => new Map(m).set(r.id, parcaYaz(m.get(r.id) ?? parcaTaslagi(r), s, deger)));
    },
  });

  const kaydet = async () => {
    if (hatalar.size > 0) { bildirim.bildir('hata', `${String(hatalar.size)} parçada hatalı hücre var; kırmızı hücreleri düzeltin.`); return; }
    const gidecek = tumu.filter((r) => PARCA_SUTUNLARI.some((s) => degisen(r, s.anahtar)));
    gonderiliyorYaz(true);
    duzen.kapat();
    const kalan = new Map(taslak);
    const reddedilen: string[] = [];
    for (const r of gidecek) {
      try {
        const d = await api.get<OnRotaCevabi>(`/proses/on-rotalar/${String(r.id)}`);
        const ilk = acilis.get(r.id) ?? r;
        const degismis = JSON.stringify(parcaTaslagi(ilk)) !== JSON.stringify(parcaTaslagi(r));
        const govde = parcaGovdesi(d.onRota, taslak.get(r.id)!, degismis ? ilk.surum : r.surum);
        await tekrarKorumaliGonder((g) => api.post<OnRotaYazmaCevabi>(`/proses/on-rotalar/${String(r.id)}/kaydet`, govde,
          { istekKimligi: g.istekKimligi, zamanAsimiMs: g.zamanAsimiMs, ...(g.sinyal ? { sinyal: g.sinyal } : {}) }), { istekKimligi: yeniIstekKimligi() });
        kalan.delete(r.id);
      } catch (e) {
        reddedilen.push(`${r.tanim}: ${hataIletisi(e, 'kaydedilemedi.')}`);
      }
    }
    await istemci.invalidateQueries({ queryKey: anahtarlar.onRotalar() });
    taslakYaz(kalan);
    gonderiliyorYaz(false);
    if (reddedilen.length === 0) bildirim.bildir('tamam', `${String(gidecek.length)} parça kaydedildi.`);
    else bildirim.bildir('hata', `${String(gidecek.length - reddedilen.length)} parça kaydedildi; kaydedilemeyen: ${reddedilen.join(' · ')}`);
  };

  const excelVer = async () => {
    excelYaz(true);
    try {
      const ayrintilar = await Promise.all(tumu.map((r) => api.get<OnRotaCevabi>(`/proses/on-rotalar/${String(r.id)}`).then((c) => c.onRota)));
      dosyaIndir('on-rota.xlsx', await sablonYaz(onRotaExcel(tumu, ayrintilar), { dolu: true }));
    } catch (e) {
      bildirim.bildir('hata', hataIletisi(e, 'Excel dosyası oluşturulamadı.'));
    } finally {
      excelYaz(false);
    }
  };

  const durdur = (o: { stopPropagation: () => void }) => { o.stopPropagation(); };
  // Parça adı solda sabit: yana kayan tabloda hangi satırın hücresine yazıldığı görünür kalır.
  const yeniSutunlar: Sutun<Satir>[] = !yazabilir ? [...sutunlar] : sutunlar.flatMap((s, i): Sutun<Satir>[] => {
    if (i === 0) return [{ ...s, sabit: s.sabit ?? 'sol' }];
    if (s.anahtar !== 'malzeme') return [s];
    // Satıra basmak ayrıntıyı açar; hücreye basmak yalnız hücreyi açar.
    return PARCA_SUTUNLARI.map((x): Sutun<Satir> => ({
      anahtar: x.anahtar, baslik: x.baslik, kartta: false, hizala: x.tur === 'sayi' ? 'sag' : undefined, csv: (r) => parcaOku(bul(r), x.anahtar),
      hucre: (r) => (
        <span className="tc-proses-or-hucre" onClick={durdur} onKeyDown={durdur}>
          {duzen.hucre(r, x, { hata: hatalar.get(r.id)?.[x.anahtar], degisti: degisen(r, x.anahtar) })}
        </span>
      ),
    }));
  });
  const ilk = tumu.find((r) => hatalar.has(r.id));
  const cubuk = !yazabilir ? null : (
    <div className="tc-proses-or-cubuk">
      <small>
        {degisenSayi > 0 ? `${String(degisenSayi)} parçada kaydedilmemiş değişiklik var`
          : telefon ? 'Telefonda parça alanları ayrıntıdaki Düzenle ile değiştirilir.' : 'Ham malzeme, ölçü, temin, miktar ve balon hücrede yazılır.'}
      </small>
      {onayliDegisen > 0 && <p className="tc-proses-not">{`${String(onayliDegisen)} onaylı parça kaydedilince taslağa döner ve yeniden onay ister.`}</p>}
      <div className="tc-proses-nc-eylem">
        <Dugme simge="download" disabled={tumu.length === 0} yukleniyor={excel} onClick={() => { void excelVer(); }}>Excel'e ver</Dugme>
        {degisenSayi > 0 && <Dugme simge="x" onClick={() => { duzen.kapat(); taslakYaz(new Map()); }}>Değişiklikleri geri al</Dugme>}
        {/* Telefonda tablo karttır, hücre yazılmaz; ekran daralmadan önce kalan değişiklik varsa Kaydet görünür kalır. */}
        {(!telefon || degisenSayi > 0) && (
          <Dugme tur="birincil" simge="check" disabled={degisenSayi === 0} yukleniyor={gonderiliyor} onClick={() => { void kaydet(); }}>
            {degisenSayi > 0 ? `Kaydet (${String(degisenSayi)} parça)` : 'Kaydet'}
          </Dugme>
        )}
      </div>
      {ilk !== undefined && (
        <p className="tc-proses-uyari" data-ton="hata" role="alert">{ilk.tanim} · {Object.values(hatalar.get(ilk.id) ?? {})[0]}</p>
      )}
    </div>
  );
  return { sutunlar: yeniSutunlar, cubuk, serit: (r) => (hatalar.has(r.id) ? 'hata' : null) };
}

const sayi = (x: string | null): number | string => (x === null ? '' : Number(x));

// Excel'e ver (4208): iki sayfa, ekrandaki sütun sırasıyla; Operasyonlar sayfası parçanın adıyla bağlanır.
export function onRotaExcel(tumu: readonly Satir[], ayrintilar: readonly OnRota[]): ExcelTanimi {
  const ad = new Map(tumu.map((r) => [r.id, r.tanim]));
  const ops = ayrintilar.flatMap((d) => d.operasyonlar.map((o) => ({ d, o })));
  return {
    ad: 'on-rota', baslik: 'Ön rota',
    kilavuz: ['Ön rota dökümü: Parçalar sayfası üst tablo, Operasyonlar sayfası her parçanın operasyon sırası.', 'Bu dosya yüklenmez. Operasyonlar sayfasından başlıklı satırları kopyalayıp bir parçanın operasyon sırasına yapıştırabilirsiniz (tip kodu ve adlar ekrandakiyle aynı).'],
    sayfalar: [
      {
        ad: 'Parçalar', kayitTuru: 'parça', anahtarSutun: '', kayitlar: tumu, anahtar: (r) => String((r as Satir).id),
        sutunlar: [
          { anahtar: 'parca', baslik: 'Parça', tur: 'metin', genislik: 32 }, { anahtar: 'ust', baslik: 'Üst parça', tur: 'metin', genislik: 28 },
          { anahtar: 'seviye', baslik: 'Seviye', tur: 'sayi' }, { anahtar: 'kart', baslik: 'Parça kartı', tur: 'metin' },
          { anahtar: 'hamMalzeme', baslik: 'Ham malzeme', tur: 'metin' }, { anahtar: 'hamOlcu', baslik: 'Ham ölçü', tur: 'metin' },
          { anahtar: 'temin', baslik: 'Temin', tur: 'metin' }, { anahtar: 'miktar', baslik: 'Üst başına', tur: 'sayi' }, { anahtar: 'balon', baslik: 'Balon', tur: 'sayi' },
          { anahtar: 'durum', baslik: 'Durum', tur: 'metin' },
        ],
        satir: (k) => {
          const r = k as Satir;
          return {
            parca: r.tanim, ust: r.ustId === null ? '' : (ad.get(r.ustId) ?? ''), seviye: r.seviye, kart: r.malzeme?.kod ?? '', hamMalzeme: r.hamMalzeme ?? '',
            hamOlcu: r.hamOlcu ?? '', temin: TEMIN_ADI[r.teminTipi], miktar: sayi(r.miktar), balon: r.balonNo ?? '', durum: ON_ROTA_DURUM[r.durum].metin,
          };
        },
      },
      {
        ad: 'Operasyonlar', kayitTuru: 'operasyon', anahtarSutun: '', kayitlar: ops, anahtar: (k) => { const x = k as (typeof ops)[number]; return `${String(x.d.id)}-${String(x.o.opNo)}`; },
        sutunlar: [
          { anahtar: 'parca', baslik: 'Parça', tur: 'metin', genislik: 32 }, { anahtar: 'opNo', baslik: 'OP', tur: 'sayi' },
          { anahtar: 'tip', baslik: 'Operasyon tipi', tur: 'metin', genislik: 24 }, { anahtar: 'tanim', baslik: 'Tanım', tur: 'metin', genislik: 28 },
          { anahtar: 'yer', baslik: 'Yer', tur: 'metin' }, { anahtar: 'sinif', baslik: 'Tezgâh sınıfı', tur: 'metin' }, { anahtar: 'disTur', baslik: 'Dış işlem türü', tur: 'metin' },
          { anahtar: 'istasyon', baslik: 'İstasyon', tur: 'metin' }, { anahtar: 'makineler', baslik: 'Makineler', tur: 'metin' },
          { anahtar: 'aparat', baslik: 'Aparat', tur: 'metin' }, { anahtar: 'takim', baslik: 'Takım', tur: 'metin' }, { anahtar: 'takimNotu', baslik: 'Takım notu', tur: 'metin' },
          { anahtar: 'olcum', baslik: 'Ölçüm aleti', tur: 'metin' }, { anahtar: 'standart', baslik: 'Standart', tur: 'metin' },
          { anahtar: 'ayarDk', baslik: 'Ayar (dk)', tur: 'sayi' }, { anahtar: 'birimDk', baslik: 'Birim (dk/adet)', tur: 'sayi' },
        ],
        satir: (k) => {
          const { d, o } = k as (typeof ops)[number];
          const dis = o.sinif === 'dis';
          return {
            parca: d.tanim, opNo: o.opNo, tip: o.operasyonTipi?.kod ?? '', tanim: o.tanim ?? o.disIslem ?? '',
            yer: dis ? 'Dışarıda' : 'İçeride', sinif: dis ? '' : SINIF_ADI[o.sinif], disTur: o.disTur === null ? '' : DIS_TUR_ADI[o.disTur], istasyon: o.istasyon?.kod ?? '',
            makineler: o.makineler.map((m) => m.kod).join(', '), aparat: o.aparat === null ? '' : APARAT_ADI[o.aparat], takim: o.takim === null ? '' : TAKIM_ADI[o.takim],
            takimNotu: o.takimNotu ?? '', olcum: o.olcumAleti === null ? '' : OLCUM_ADI[o.olcumAleti], standart: o.standart ?? '', ayarDk: sayi(o.ayarDk), birimDk: sayi(o.birimDk),
          };
        },
      },
    ],
  };
}
