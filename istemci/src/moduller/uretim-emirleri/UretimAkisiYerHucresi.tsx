import { useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MalzemeIstegiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { FasonHareketiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiSatiri, UretimAkisiYerleriCevabi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import type { UretimAkisiYerYonu } from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import { Dugme, Girdi, Menu, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { tasinamayanUyarisi } from './fason-uyari.ts';
import { hatadanSonraKimlik } from './uretim-akisi-giris.ts';
import {
  gerekceGerekir, geriAlma, ilkMiktar, islemMetni, neredenPasifi, nereyePasifi, onayHatalari, onayIstegi, yerMetni, yerSecilir, type AkisYeri,
} from './uretim-akisi-yer.ts';

// 4248 D6: Nereden/Nereye hücresi. Basınca yer listesi (ortak Menu; liste ilk açılışta okunur); seçim satırda özet, miktar ve gerekirse
// gerekçeyle Onayla/Vazgeç olur; onaylanan son işlem hücrede hali ve Geri al'ıyla görünür.
export interface YerYetkisi { istek: boolean; fason: boolean; geriAl: boolean; istekIptal: boolean }

const durdur = (o: { stopPropagation: () => void }) => { o.stopPropagation(); };

export function UretimAkisiYerHucresi({ satir, yon, yetki }: { satir: UretimAkisiSatiri; yon: UretimAkisiYerYonu; yetki: YerYetkisi }) {
  const mevcut = yon === 'nereden' ? satir.nereden : satir.nereye;
  const [istendi, setIstendi] = useState(false);
  const [secim, setSecim] = useState<AkisYeri | null>(null);
  const [miktar, setMiktar] = useState('');
  const [gerekce, setGerekce] = useState('');
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [denendi, setDenendi] = useState(false);
  // 4401 D3: seçim "Başka yere taşı"dan geldiyse onay son taşımayı geri alıp parçayı bu yere gönderir (tek işlem, tüm miktar).
  const [baska, setBaska] = useState(false);
  const bildirim = useBildirim();
  const istemci = useQueryClient();
  const isEmriId = satir.adim?.id ?? 0;
  const secilir = yerSecilir(satir) && (yetki.istek || (yon === 'nereye' && yetki.fason));
  const liste = useQuery({
    queryKey: [...anahtarlar.hepsi, 'uretim-akisi', 'yerler', isEmriId, yon] as const,
    queryFn: () => api.get<UretimAkisiYerleriCevabi>(`/akis/uretim-akisi/yerler?isEmriId=${String(isEmriId)}&yon=${yon}`),
    enabled: secilir && istendi,
  });
  const onay = liste.data?.onay ?? null;
  const islem = mevcut?.islem ?? null;
  const geri = geriAlma(islem, yetki);
  const hali = islemMetni(yon, islem);

  const yerYazisi: string | null = mevcut == null ? null : yerMetni(mevcut);
  const metin: ReactNode = yerYazisi ?? (yon === 'nereden' && satir.giren !== null && yerSecilir(satir) ? <span className="tc-ua-eksik">İstasyonda yok</span> : null);
  // Hal düğmenin dışında, kendi satırındadır: dar kartta yer adıyla birlikte sözcük içinden bölünmesin.
  const halYazisi = hali === null ? null : <small className="tc-ua-yer-hal">{hali}</small>;

  const tazele = () => istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
  const vazgec = () => { setSecim(null); setGerekce(''); setDenendi(false); setBaska(false); };
  const sec = (y: AkisYeri) => { setSecim(y); setMiktar(ilkMiktar(yon, y, onay, satir.cikan)); setGerekce(''); setDenendi(false); setBaska(false); setKimlik(yeniIstekKimligi()); };
  const baskaSec = (y: AkisYeri) => { setSecim(y); setGerekce(''); setDenendi(false); setBaska(true); setKimlik(yeniIstekKimligi()); };
  const baskaKilidi = useRef(false);
  const baskaYereTasi = async () => {
    if (secim === null || geri?.tur !== 'hareket') return;
    setDenendi(true);
    const gerekceli = gerekceGerekir(yon, secim);
    if (gerekceli && gerekce.trim().length < 3) return;
    if (baskaKilidi.current) return;
    baskaKilidi.current = true;
    setGonderiliyor(true);
    try {
      await api.post(`/stok/hareketler/${String(geri.id)}/baska-yere`, {
        hedef: secim.konumId !== null ? { konumId: secim.konumId } : { istasyonId: secim.istasyonId }, gerekce: gerekceli ? gerekce.trim() : null, kaynakKimligi: kimlik,
      }, { istekKimligi: kimlik });
      bildirim.bildir('tamam', 'Başka yere taşındı.');
      vazgec();
      await tazele();
    } catch (h) {
      bildirim.bildir('hata', hataIletisi(h, 'Başka yere taşınamadı.'));
      setKimlik(hatadanSonraKimlik(h, kimlik));
    } finally {
      baskaKilidi.current = false;
      setGonderiliyor(false);
    }
  };

  const onayla = async () => {
    if (secim === null) return;
    setDenendi(true);
    const istek = onayIstegi({ yon, satir, yer: secim, onay, miktar, gerekce, kimlik });
    if (istek === null) return;
    setGonderiliyor(true);
    try {
      const c = await api.post<Partial<FasonHareketiCevabi>>(istek.yol, istek.govde);
      if (secim.tur === 'fason' && (c.tasinamayan ?? 0) > 0) bildirim.bildir('hata', tasinamayanUyarisi(satir.emir?.no ?? '', c.tasinamayan!));
      else if (c.uyari !== undefined) bildirim.bildir('uyari', c.uyari);
      else bildirim.bildir('tamam', yon === 'nereden' ? 'Malzeme istendi.' : secim.tur === 'fason' ? 'Fasona gönderildi.' : 'Taşındı.');
      vazgec();
      await tazele();
    } catch (h) {
      bildirim.bildir('hata', hataIletisi(h, 'İşlem yazılamadı.'));
    } finally {
      setGonderiliyor(false);
    }
  };
  const geriAl = async () => {
    if (geri === null) return;
    setGonderiliyor(true);
    try {
      if (geri.tur === 'hareket') await api.post(`/stok/hareketler/${String(geri.id)}/geri-al`, { aciklama: null });
      else {
        const { istek } = await api.get<MalzemeIstegiCevabi>(`/stok/malzeme-istekleri/${String(geri.id)}`);
        await api.post(`/stok/malzeme-istekleri/${String(geri.id)}/iptal-et`, { surum: istek.surum });
      }
      bildirim.bildir('tamam', geri.tur === 'hareket' ? 'Taşıma geri alındı.' : 'İstek iptal edildi.');
      await tazele();
    } catch (h) {
      bildirim.bildir('hata', hataIletisi(h, 'Geri alınamadı.'));
    } finally {
      setGonderiliyor(false);
    }
  };

  if (!secilir) return metin === null && halYazisi === null ? null : <span className="tc-ua-yer">{metin}{halYazisi}</span>;

  if (secim !== null && baska) {
    const gerekceli = gerekceGerekir(yon, secim);
    const gerekceHatasi = denendi && gerekceli && gerekce.trim().length < 3 ? 'Rota dışı yere taşıyorsunuz; gerekçe yazın (en az 3 harf).' : undefined;
    const ozet = `${satir.emir?.no ?? ''} · OP ${String(satir.adim?.opNo ?? '')} ${satir.adim?.ad ?? ''}: Başka yere taşı, ${mevcut?.ad ?? ''} → ${secim.ad}`;
    return (
      <span className="tc-ua-yer-onay" role="group" aria-label={ozet} onClick={durdur} onKeyDown={durdur}>
        <span className="tc-ua-yer-ozet">{ozet}</span>
        <small className="tc-ua-yer-not">Son taşıma geri alınır, parçanın tamamı bu yere gider; ikisi tek işlemdir.</small>
        {gerekceli && (
          <Girdi etiket="Gerekçe (rota dışı)" value={gerekce} maxLength={200} hata={gerekceHatasi} disabled={gonderiliyor}
            onChange={(o) => { setGerekce(o.target.value); }} />
        )}
        <span className="tc-ua-yer-dugmeler">
          <Dugme tur="birincil" simge="check" disabled={gonderiliyor} onClick={() => { void baskaYereTasi(); }}>Onayla</Dugme>
          <Dugme simge="x" aria-label="Vazgeç" title="Vazgeç" disabled={gonderiliyor} onClick={vazgec} />
        </span>
      </span>
    );
  }

  if (secim !== null) {
    const h = denendi ? onayHatalari({ yon, yer: secim, onay, miktar, gerekce }) : {};
    const birim = yon === 'nereden' ? (satir.giren?.birim ?? '') : 'ad';
    // Tablo yatay kaydığında Emir ve Adım görünmeyebilir: özet satırın kimliğini ve yönü kendisi söyler.
    const kimlik = `${satir.emir?.no ?? ''} · OP ${String(satir.adim?.opNo ?? '')} ${satir.adim?.ad ?? ''}`.trim();
    const islemAdi = yon === 'nereden' ? 'Malzeme iste' : secim.tur === 'fason' ? 'Fasona gönder' : 'Taşı';
    const nereden = yon === 'nereden' ? secim.ad : (mevcut?.ad ?? satir.istasyon?.ad ?? 'İstasyon');
    const nereye = yon === 'nereden' ? (satir.istasyon?.ad ?? 'İstasyon') : secim.ad;
    const ozet = `${kimlik}: ${islemAdi}, ${nereden} → ${nereye}`;
    const miktarYazisi = miktar.trim() === '' ? '' : `, ${miktar.trim()}${birim === '' ? '' : ` ${birim}`}`;
    return (
      <span className="tc-ua-yer-onay" role="group" aria-label={ozet} onClick={durdur} onKeyDown={durdur}>
        <span className="tc-ua-yer-ozet">{ozet}{miktarYazisi !== '' && <span className="tc-ua-yer-miktar">{miktarYazisi}</span>}</span>
        <Girdi etiket={`Miktar${birim === '' ? '' : ` (${birim})`}`} inputMode="decimal" value={miktar} hata={h.miktar} disabled={gonderiliyor}
          onChange={(o) => { setMiktar(o.target.value); }} />
        {gerekceGerekir(yon, secim) && (
          <Girdi etiket="Gerekçe (rota dışı)" value={gerekce} maxLength={200} hata={h.gerekce} disabled={gonderiliyor}
            onChange={(o) => { setGerekce(o.target.value); }} />
        )}
        {h.genel !== undefined && <small className="tc-ua-uyari" role="alert">{h.genel}</small>}
        <span className="tc-ua-yer-dugmeler">
          <Dugme tur="birincil" simge="check" disabled={gonderiliyor} onClick={() => { void onayla(); }}>Onayla</Dugme>
          <Dugme simge="x" aria-label="Vazgeç" title="Vazgeç" disabled={gonderiliyor} onClick={vazgec} />
        </span>
      </span>
    );
  }

  const pasifi = (y: AkisYeri): string | null => {
    const p = yon === 'nereden' ? neredenPasifi(y, onay) : nereyePasifi(y, onay);
    if (p !== null) return p;
    if (y.tur === 'fason') return yetki.fason ? null : 'Fasona gönderme yetkiniz yok';
    return yetki.istek ? null : 'Yetkiniz yok';
  };
  const ogeler = (liste.data?.yerler ?? []).map((y, i) => {
    const p = pasifi(y);
    return {
      anahtar: `${String(i)}-${y.ad}`,
      baslik: `${yerMetni(y)}${y.serbest === null ? '' : ` · ${y.serbest} serbest`}${gerekceGerekir(yon, y) ? ' · rota dışı, gerekçe ister' : ''}`,
      pasif: p !== null, pasifNedeni: p ?? undefined,
      sec: () => { sec(y); },
    };
  });
  // 4401 D3: son taşımanın yerine başka iç yer; bugünkü yer ve fason dışarıda. Adımın çıktısı taşındığı için istasyonda olmayabilir
  // (Nereye'nin "çıktı yok" pasifi burada geçmez); yetki: geri alma (Geri al'ın kendisi) ve akıştan gönderme.
  const baskaOgeleri = (liste.data?.yerler ?? []).filter((y) => y.tur !== 'fason' && y.konumId !== (mevcut?.konumId ?? null)).map((y, i) => ({
    anahtar: `b${String(i)}-${y.ad}`,
    baslik: `${yerMetni(y)}${gerekceGerekir(yon, y) ? ' · rota dışı, gerekçe ister' : ''}`,
    pasif: y.pasif !== null, pasifNedeni: y.pasif ?? undefined,
    sec: () => { baskaSec(y); },
  }));
  const baskaYereVar = yon === 'nereye' && geri?.tur === 'hareket' && yetki.istek;
  const bosMetin = liste.isError ? hataIletisi(liste.error, 'Yer listesi alınamadı.')
    : liste.isPending ? 'Yerler yükleniyor…'
      : ogeler.length === 0 ? (yon === 'nereden' ? 'Girdi tanımlı değil ya da hiçbir yerde yok' : 'Gönderilecek yer yok') : null;
  return (
    <span className="tc-ua-yer" onClick={durdur} onKeyDown={durdur}
      onPointerEnter={() => { setIstendi(true); }} onFocus={() => { setIstendi(true); }} onPointerDown={() => { setIstendi(true); }}>
      <Menu etiket={`${yon === 'nereden' ? 'Nereden' : 'Nereye'} seç: ${satir.adim === null ? '' : `OP ${String(satir.adim.opNo)}`}`} simge={null}
        metin={<span className="tc-ua-yer-metin">{metin ?? '—'}<Simge ad="down" boyut="k" /></span>} ogeler={ogeler}
        ust={bosMetin === null ? undefined : () => <small className="tc-ua-yer-bos" role="status">{bosMetin}</small>} />
      {halYazisi}
      {geri !== null && (
        <Dugme simge="rotate" disabled={gonderiliyor} aria-label={`Geri al: ${yon === 'nereden' ? 'istek' : 'taşıma'}`} onClick={() => { void geriAl(); }}>Geri al</Dugme>
      )}
      {baskaYereVar && (
        <Menu etiket={`Başka yere taşı: ${satir.adim === null ? '' : `OP ${String(satir.adim.opNo)}`}`} simge="route" metin="Başka yere taşı" ogeler={baskaOgeleri}
          ust={liste.isPending ? () => <small className="tc-ua-yer-bos" role="status">Yerler yükleniyor…</small>
            : baskaOgeleri.length === 0 ? () => <small className="tc-ua-yer-bos" role="status">Taşınacak başka yer yok</small> : undefined} />
      )}
    </span>
  );
}
