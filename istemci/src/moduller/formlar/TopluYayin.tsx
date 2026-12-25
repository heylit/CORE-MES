import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SablonOzeti, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { kisaHucreler } from '#paylasilan/sozlesme/formlar-izgara.ts';
import { Dugme, Bant, Ilerleme, Pencere, Rozet, Tablo, useTelefon, type Sutun } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { AdHucresi } from './AdHucresi.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { sablonPdf } from './form-pdf.ts';
import { SABLON_DURUMU, tarihMetni, yayimEngeli } from './gorunum.ts';
import { ortakDosyaGondericisi } from './ortak-kayit.ts';
import { RolSecimi } from './RolSecimi.tsx';
import { useSiraliIs, type IsSonucu } from './sirali-is.ts';

// Seçilen taslaklar kâğıttaki revizyon no ve tarihiyle yayımlanır. Kişisel bilgili formların onaylayanı burada bir kez seçilir.
interface Satir { s: SablonOzeti; engel: string | null; sonuc: IsSonucu | null }

export function TopluYayin({ secilen, kapat }: { secilen: readonly SablonOzeti[]; kapat: () => void }) {
  const istemci = useQueryClient();
  const telefon = useTelefon();
  const logo = useKurumLogosu();
  const ortakDosyayaYazar = useYetki().var('formlar.ayar-yaz');
  const [onaylayan, onaylayanYaz] = useState<number[]>([]);
  const [sonuclar, sonuclarYaz] = useState<ReadonlyMap<number, IsSonucu>>(new Map());
  const satirlar = useMemo(() => secilen.map((s): Satir => ({ s, engel: yayimEngeli(s, onaylayan.length > 0), sonuc: sonuclar.get(s.id) ?? null })), [secilen, onaylayan, sonuclar]);
  const { durum, baslat, durdur } = useSiraliIs<Satir>(async ({ s }) => {
    let { surum } = s;
    if (s.tasarim?.kisisel === true && !s.tasarim.onaylayanVar) {
      const t = await api.get<SablonTasarimCevabi>(`/formlar/tasarim/${String(s.id)}`);
      ({ surum } = await api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(s.id)}/kaydet`, { bilgi: { ...t.bilgi, onaylayanRoller: onaylayan }, icerik: kisaHucreler(t.icerik), surum }));
    }
    const revNo = s.tasarim?.asilRevNo ?? '';
    const c = await api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(s.id)}/yayinla`, { revNo, revTarihi: s.tasarim?.asilRevTarihi, ozet: `Kâğıttaki Rev ${revNo} ile yayımlandı.`, surum });
    const rev = c.revizyonlar[0];
    if (!ortakDosyayaYazar || rev === undefined) return { tur: 'tamam', not: null };
    // Yayım bitmiştir; PDF'in Ortak Dosyalar'a eklenememesi onu geri almaz.
    const eklendi = await ortakDosyaGondericisi(s.id, rev.id, (r) => sablonPdf({
      ad: r.ad, kod: r.kod, yon: r.yon, revNo: r.revNo, revTarihi: r.revTarihi, bolum: s.kategori, taslak: false, icerik: r.icerik,
    }, logo.data?.logo ?? null))().then(() => true, () => false);
    return { tur: 'tamam', not: eklendi ? null : "PDF'i Ortak Dosyalar'a eklenemedi." };
  }, (h) => (h instanceof ApiHatasi && h.durum === 409 && h.sunucuIletisi === null ? 'Bu arada değişti; yayımlanmadı.' : hataIletisi(h, 'Yayımlanamadı.')));

  const bekleyen = satirlar.filter((x) => x.engel === null && x.sonuc === null);
  const kisisel = secilen.some((s) => s.durum === 'taslak' && s.tasarim?.kisisel === true && !s.tasarim.onaylayanVar);
  const yayimla = async () => {
    const r = await baslat(bekleyen);
    sonuclarYaz((e) => new Map([...e, ...[...r].map(([x, y]) => [x.s.id, y] as const)]));
    void istemci.invalidateQueries({ queryKey: anahtarlar.kok });
  };
  const yayimlanan = [...sonuclar.values()].filter((x) => x.tur === 'tamam').length;
  const taslaklar = satirlar.filter((x) => x.s.durum === 'taslak');
  const ozet = ([['Yayımlanan', yayimlanan], ['Yayımlanacak', bekleyen.length], ['Taslak kalan', taslaklar.length - yayimlanan - bekleyen.length], ['Taslak olmayan', satirlar.length - taslaklar.length]] as const)
    .filter(([, n]) => n > 0).map(([ad, n]) => `${ad}: ${String(n)}`).join(' · ');
  // Taslak kalanlar önce: ne yapılacağını söyleyen satır listede aranmaz.
  const sira = (x: Satir) => (x.s.durum !== 'taslak' ? 3 : x.sonuc === null ? (x.engel === null ? 1 : 0) : x.sonuc.tur === 'tamam' ? 2 : 0);
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'no', baslik: 'No', hucre: (x) => x.s.kod, mono: true, kirilmaz: true, kartta: false },
    { anahtar: 'ad', baslik: 'Ad', kartTamSatir: true, hucre: (x) => <AdHucresi ad={x.s.ad} alt={[telefon ? x.s.kod : null, x.sonuc?.not ?? (x.sonuc === null && x.s.durum === 'taslak' ? x.engel : null)]} /> },
    { anahtar: 'rev', baslik: 'Rev', hucre: (x) => (x.s.tasarim?.asilRevNo ? `${x.s.tasarim.asilRevNo} · ${tarihMetni(x.s.tasarim.asilRevTarihi)}` : null), kartta: true, kirilmaz: true },
    { anahtar: 'durum', baslik: 'Durum', kartRozet: true, hucre: (x) => (x.sonuc !== null
      ? <Rozet ton={x.sonuc.tur === 'tamam' ? 'tamam' : 'hata'}>{x.sonuc.tur === 'tamam' ? 'Yayımlandı' : 'Yayımlanmadı'}</Rozet>
      : <Rozet ton={x.engel === null ? 'bilgi' : 'pasif'}>{x.s.durum !== 'taslak' ? SABLON_DURUMU[x.s.durum].zaten : x.engel === null ? 'Yayımlanacak' : 'Kalır'}</Rozet>) },
  ];
  return (
    <Pencere acik kapat={() => { durdur(); kapat(); }} tur="yan" baslik="Taslakları yayımla"
      alt={durum.calisiyor ? <Dugme onClick={durdur}>Durdur</Dugme> : bekleyen.length === 0
        ? <Dugme tur="birincil" onClick={kapat}>Kapat</Dugme>
        : <Dugme tur="birincil" simge="check" onClick={() => { void yayimla(); }}>{`${String(bekleyen.length)} formu yayımla`}</Dugme>}>
      <div className="tc-frm-yigin">
        <p>Formlar kâğıttaki revizyon no ve tarihiyle yayımlanır ve doldurmaya açılır.</p>
        {!durum.calisiyor && <p role="status">{ozet}</p>}
        {kisisel && !durum.calisiyor && sonuclar.size === 0 && (
          <RolSecimi etiket="Kişisel bilgili formları kim onaylar" secili={onaylayan} yaz={onaylayanYaz} aciklama="Doldurulan formu yalnız dolduran, bu roller ve yönetici okur. Seçilmezse bu formlar taslak kalır." />
        )}
        {durum.calisiyor && (
          <div role="status" className="tc-frm-yigin">
            <span>{`${String(durum.biten)} / ${String(durum.toplam)} form yayımlandı`}</span>
            <Ilerleme deger={durum.biten} en={durum.toplam} etiket="Yayımlanan form" />
          </div>
        )}
        {!durum.calisiyor && durum.kesildi && <Bant ton="uyari">{`Bağlantı ya da oturum kesildi: ${String(yayimlanan)} form yayımlandı, ${String(bekleyen.length)} form kaldı.`}</Bant>}
        {secilen.length === 0 ? <Bant ton="uyari" rol="note">Seçilenlerde form yok. Prosedür, talimat ve mevzuat bu işleme girmez.</Bant> : <Tablo<Satir> etiket="Seçilen formlar" satirlar={satirlar.toSorted((a, b) => sira(a) - sira(b))} satirAnahtari={(x) => x.s.id} sutunlar={sutunlar} kip="kayit" />}
      </div>
    </Pencere>
  );
}
