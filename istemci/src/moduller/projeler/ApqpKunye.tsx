import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KisiSecenekleriCevabi } from '#paylasilan/sozlesme/projeler.ts';
import type { ApqpCevabi, EkipAlani } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { Dugme, Girdi, IsaretKutusu, Kart, KayitHatasi, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../ortak/veri/acilis-kaydi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useApqpKomutu } from './KapiPenceresi.tsx';
import { gunFarki, tarihMetni } from './gosterim.ts';

export const EKIP_ALANI_METNI: Record<EkipAlani, string> = {
  tasarim: 'Tasarım', uretim: 'Üretim', planlama: 'Planlama', kalite: 'Kalite', 'satin-alma': 'Satın alma',
};
const EKIP_ALANLARI = Object.keys(EKIP_ALANI_METNI) as EkipAlani[];

type Kayit = NonNullable<ApqpCevabi['apqp']>;

// SOP'a kalan gün; geçmişte kalan SOP "N gün geçti", tarih yoksa tire.
export function kalanMetni(sop: string | null, gun: string): string {
  const fark = gunFarki(gun, sop);
  if (fark === null) return '—';
  if (fark < 0) return `${String(-fark)} gün geçti`;
  return fark === 0 ? 'Bugün' : `${String(fark)} gün`;
}

// 4205 D1: proje künyesi (PPAP sunumu, SOP, kalan gün) ve çapraz fonksiyonlu ekip. Düzenleme apqp-yaz ile, kapalı projede kapalı.
export function KunyeKarti({ projeId, kayit, yazar, acik, gun }: { projeId: number; kayit: Kayit; yazar: boolean; acik: boolean; gun: string }) {
  const [duzenle, duzenleYaz] = useState(false);
  return (
    <Kart baslik="Proje künyesi" simge="file"
      sag={yazar && acik ? <Dugme simge="edit" onClick={() => { duzenleYaz(true); }}>Künyeyi düzenle</Dugme> : undefined}>
      <dl className="tc-prj-bilgi">
        <dt>PPAP sunumu</dt><dd className="tc-prj-apqp-tarih">{tarihMetni(kayit.ppapSunumTarihi)}</dd>
        <dt>Seri üretim (SOP)</dt><dd className="tc-prj-apqp-tarih">{tarihMetni(kayit.sopTarihi)}</dd>
        <dt>SOP'a kalan</dt><dd className="tc-prj-apqp-tarih">{kalanMetni(kayit.sopTarihi, gun)}</dd>
      </dl>
      {kayit.ekip.length === 0
        ? <p className="tc-prj-soluk">Ekip yazılmamış.</p>
        : (
          <ul className="tc-prj-apqp-ekip" aria-label="APQP ekibi">
            {kayit.ekip.map((u) => (
              <li key={`${u.alan}-${String(u.kisiId)}`}>
                <span className="tc-prj-soluk">{EKIP_ALANI_METNI[u.alan]}</span>
                <strong>{u.kisiAd ?? '—'}</strong>
                {u.lider && <span className="tc-prj-apqp-lider">Lider</span>}
              </li>
            ))}
          </ul>
        )}
      {duzenle && <KunyePenceresi projeId={projeId} kayit={kayit} kapat={() => { duzenleYaz(false); }} />}
    </Kart>
  );
}

interface Uye { alan: EkipAlani | ''; kisi: string; lider: boolean }

interface KunyeOzellikleri { projeId: number; kayit: Kayit; kapat: () => void }

function KunyePenceresi({ kayit: canli, ...z }: KunyeOzellikleri) {
  const { kayit, anahtar, yenile } = useAcilisFormu(canli);
  return <KunyeFormu key={anahtar} kayit={kayit} yenile={yenile} {...z} />;
}

function KunyeFormu({ projeId, kayit, kapat, yenile }: KunyeOzellikleri & { yenile: (() => void) | undefined }) {
  const kimlik = useId();
  const [sop, sopYaz] = useState(kayit.sopTarihi ?? '');
  const [ppap, ppapYaz] = useState(kayit.ppapSunumTarihi ?? '');
  const [ekip, ekipYaz] = useState<Uye[]>(() => kayit.ekip.map((u) => ({ alan: u.alan, kisi: String(u.kisiId), lider: u.lider })));
  const [hata, hataYaz] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const hataYeri = useRef<HTMLParagraphElement>(null);
  const eklenen = useRef(false);
  // Dar ekranda hata formun sonunda görünüm dışında kalmasın: hata görünür yere kayar; eksik satır varsa ilk boş seçici odak alır.
  useEffect(() => {
    if (hata === null) return;
    hataYeri.current?.scrollIntoView?.({ block: 'nearest' });
    const bos = [...(form.current?.querySelectorAll<HTMLSelectElement>('.tc-prj-apqp-ekip-satir select') ?? [])].find((x) => x.value === '');
    bos?.focus();
  }, [hata]);
  // "Üye ekle" sonrası yeni satırın Alan seçicisi odak alır.
  useEffect(() => {
    if (!eklenen.current) return;
    eklenen.current = false;
    const satirlar = form.current?.querySelectorAll<HTMLElement>('.tc-prj-apqp-ekip-satir');
    satirlar?.[satirlar.length - 1]?.querySelector('select')?.focus();
  }, [ekip.length]);
  const kisiler = useQuery({ queryKey: anahtarlar.sorumlular, queryFn: () => api.get<KisiSecenekleriCevabi>('/projeler/sorumlu-secenekleri') });
  const komut = useApqpKomutu<unknown>(projeId, '/kunye', kapat);
  // Pasifleşmiş eski üye seçicide yine adıyla görünür; yeni seçilemez (sunucu da reddeder).
  const secenekler = [
    ...(kisiler.data?.kisiler ?? []).map((k) => ({ deger: String(k.id), baslik: k.ad })),
    ...kayit.ekip.filter((u) => !(kisiler.data?.kisiler ?? []).some((k) => k.id === u.kisiId))
      .map((u) => ({ deger: String(u.kisiId), baslik: u.kisiAd ?? `Kişi ${String(u.kisiId)}` })),
  ].filter((s, i, l) => l.findIndex((x) => x.deger === s.deger) === i);
  const uyeYaz = (i: number, degisen: Partial<Uye>) => {
    ekipYaz((l) => l.map((u, j) => (j === i ? { ...u, ...degisen } : degisen.lider === true ? { ...u, lider: false } : u)));
    hataYaz(null);
  };

  const ilet = (o: FormEvent) => {
    o.preventDefault();
    if (ekip.some((u) => u.alan === '' || u.kisi === '')) { hataYaz('Her ekip satırında alan ve kişi seçin.'); return; }
    const anahtarlar = ekip.map((u) => `${u.alan}:${u.kisi}`);
    if (new Set(anahtarlar).size !== anahtarlar.length) { hataYaz('Aynı kişi aynı alanda iki kez yazılamaz.'); return; }
    komut.mutate({
      sopTarihi: sop === '' ? null : sop, ppapSunumTarihi: ppap === '' ? null : ppap, surum: kayit.surum,
      ekip: ekip.map((u) => ({ alan: u.alan, kisiId: Number(u.kisi), lider: u.lider })),
    });
  };

  return (
    <Pencere
      acik kapat={kapat} baslik="Proje künyesi" genis
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" type="submit" form={kimlik} yukleniyor={komut.isPending}>Kaydet</Dugme>
        </>
      )}
    >
      <form id={kimlik} ref={form} className="tc-form" onSubmit={ilet} noValidate>
        <Girdi etiket="PPAP sunumu" type="date" value={ppap} onChange={(e) => { ppapYaz(e.target.value); hataYaz(null); }} />
        <Girdi etiket="Seri üretim (SOP)" type="date" value={sop} onChange={(e) => { sopYaz(e.target.value); hataYaz(null); }} />
        {ppap !== '' && sop !== '' && ppap > sop && <p className="tc-form-tam tc-prj-apqp-uyari-metin" role="status">PPAP sunumu SOP'tan sonra.</p>}
        <fieldset className="tc-form-tam tc-prj-apqp-ekip-form">
          <legend>Çapraz fonksiyonlu ekip</legend>
          {ekip.length === 0 && <p className="tc-prj-soluk">Ekip yazılmamış.</p>}
          {ekip.map((u, i) => (
            <div key={i} className="tc-prj-apqp-ekip-satir" role="group" aria-label={`Ekip üyesi ${String(i + 1)}`}>
              <Secim etiket="Alan" required value={u.alan} bosSecenek="Seçin"
                secenekler={EKIP_ALANLARI.map((a) => ({ deger: a, baslik: EKIP_ALANI_METNI[a] }))}
                onChange={(e) => { uyeYaz(i, { alan: e.target.value as EkipAlani | '' }); }} />
              <Secim etiket="Kişi" required value={u.kisi} bosSecenek="Seçin" secenekler={secenekler}
                onChange={(e) => { uyeYaz(i, { kisi: e.target.value }); }} />
              <IsaretKutusu etiket="Lider" checked={u.lider} onChange={(e) => { uyeYaz(i, { lider: e.target.checked }); }} />
              <Dugme simge="trash" aria-label={`Ekip üyesi ${String(i + 1)} sil`}
                onClick={() => { ekipYaz((l) => l.filter((_, j) => j !== i)); hataYaz(null); }} />
            </div>
          ))}
          <Dugme simge="user-plus"
            onClick={() => { eklenen.current = true; ekipYaz((l) => [...l, { alan: '', kisi: '', lider: false }]); hataYaz(null); }}>Üye ekle</Dugme>
        </fieldset>
        {hata !== null && <p ref={hataYeri} className="tc-form-tam tc-prj-hata" role="alert">{hata}</p>}
        {hata === null && komut.isError && <div className="tc-form-tam"><KayitHatasi ileti={hataIletisi(komut.error, 'Künye kaydedilemedi')} yenile={yenile} /></div>}
      </form>
    </Pencere>
  );
}
