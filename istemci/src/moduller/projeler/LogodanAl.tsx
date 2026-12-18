import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate } from 'react-router-dom';
import type { LogodanProjeAlmaCevabi, LogodanProjeCevabi, LogodanProjeKaydi } from '#paylasilan/sozlesme/logo.ts';
import { Dugme, DurumKutusu, Kart, Rozet, Sekmeler, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import './logodan-al.css';

// 4174 dilim 2 (karar a): Projeler > Logo'dan al. Proje siparişsiz açılmaz (PRJ-10): bu Logo projesine ait, CORE'a Logo'dan alınmış onaylı
// sipariş seçilir; proje Logo kod ve adıyla o siparişle açılır ve Logo kaydına bağlanır. Aynı kodlu CORE projesi varsa yalnız bağlanır.
// Logo'ya bir şey yazılmaz. Asıl denetim sunucudadır: Logo yeniden okunur, kural yeniden uygulanır.
// Sunucudaki LOGO_BELGE_ARAMA_EN_AZ ile aynı; istemci zod taşıyan dosyayı değer olarak ithal etmez.
const ARAMA_EN_AZ = 3;
type Durum = LogodanProjeKaydi['durum'];

const SEKMELER: readonly { anahtar: Durum; baslik: string }[] = [
  { anahtar: 'alinabilir', baslik: 'Alınabilir' },
  { anahtar: 'bagla', baslik: 'Bağlanacak' },
  { anahtar: 'eksikli', baslik: 'Eksikli' },
  { anahtar: 'core', baslik: 'CORE\'da' },
];
const DURUM_ROZETI: Record<Durum, { ton: RozetTonu; metin: (k: LogodanProjeKaydi) => string }> = {
  alinabilir: { ton: 'tamam', metin: (k) => { const n = k.siparisler.filter((s) => s.onayli).length; return n === 0 ? 'Siparişsiz alınır' : `${String(n)} onaylı sipariş`; } },
  bagla: { ton: 'bilgi', metin: () => 'Aynı kod CORE\'da' },
  eksikli: { ton: 'hata', metin: (k) => `${String(k.eksikler.length)} eksik` },
  core: { ton: 'pasif', metin: () => 'Bağlı' },
};

// Tekrar korumalı gönderim: sonucu bilinmeyen gönderim aynı kimlikle yinelenir, reddedilen yenilenir.
function useGonderim() {
  const son = useRef<{ anahtar: string; kimlik: string } | null>(null);
  return async (yol: string, govde: object): Promise<LogodanProjeCevabi> => {
    const anahtar = `${yol} ${JSON.stringify(govde)}`;
    const istekKimligi = son.current?.anahtar === anahtar ? son.current.kimlik : yeniIstekKimligi();
    son.current = { anahtar, kimlik: istekKimligi };
    try {
      const c = await tekrarKorumaliGonder((d) => api.post<LogodanProjeCevabi>(yol, govde, d), { istekKimligi });
      son.current = null;
      return c;
    } catch (hata) {
      if (!yenidenDenenebilirMi(hata)) son.current = null;
      throw hata;
    }
  };
}

function Ayrinti({ k, sonuc, calisiyor, al, bagla }: {
  k: LogodanProjeKaydi; sonuc: { tur: 'tamam'; c: LogodanProjeCevabi } | { tur: 'hata'; ileti: string } | null; calisiyor: boolean;
  al: (siparisId: number | undefined) => void; bagla: () => void;
}) {
  const onaylilar = k.siparisler.filter((s) => s.onayli);
  // 4612 D4: proje siparişsiz de açılır; 0 seçimi "siparişsiz"dır. Onaylı sipariş varsa ilki önerilir.
  const [secilen, secilenYaz] = useState<number | null>(null);
  const siparis = secilen === 0 ? null : onaylilar.find((s) => s.siparisId === secilen) ?? onaylilar[0] ?? null;
  const r = DURUM_ROZETI[k.durum];
  return (
    <Kart baslik={`${k.kod} · ${k.ad}`} sag={<Rozet ton={r.ton}>{r.metin(k)}</Rozet>}>
      <div className="tc-pla-yigin">
        <dl className="tc-pla-ozellikler">
          <div className="tc-pla-ozellik"><dt>Logo proje kodu</dt><dd className="mono">{k.kod}</dd></div>
          <div className="tc-pla-ozellik"><dt>Logo proje adı</dt><dd>{k.ad}</dd></div>
          <div className="tc-pla-ozellik"><dt>Logo cari</dt><dd>{k.cariKodu ?? '—'}</dd></div>
          {k.durum === 'alinabilir' && <div className="tc-pla-ozellik"><dt>Firma</dt><dd>{siparis === null ? 'Logo carisinden (yoksa siparişinden) gelir' : 'Seçilen siparişten gelir'}</dd></div>}
        </dl>
        {sonuc?.tur === 'tamam' && (
          <p className="tc-pla-bildirim tc-pla-bildirim-tamam" role="status">
            {`Proje ${sonuc.c.kod} CORE'da açık ve Logo kaydına bağlı. `}
            <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`/projeler/${String(sonuc.c.projeId)}`}>Projeyi aç</Link>
          </p>
        )}
        {sonuc?.tur === 'hata' && <p className="tc-pla-hata" role="alert">{sonuc.ileti}</p>}
        {k.durum === 'core' && k.core !== null && (
          <p className="tc-pla-bildirim" role="status">
            {`Bu Logo projesi CORE'da ${k.core.ad ?? k.kod} ile bağlı; yeniden alınmaz. `}
            <Link to={`/projeler/${String(k.core.projeId)}`}>CORE'da aç</Link>
          </p>
        )}
        {k.durum === 'bagla' && k.bagla !== null && sonuc?.tur !== 'tamam' && (
          <>
            <p className="tc-pla-bildirim" role="status">
              {`CORE'da aynı kodlu proje var: ${k.bagla.kod} · ${k.bagla.ad}. Yeni proje açılmaz; bu Logo kaydına bağlanır.`}
            </p>
            <div className="tc-pla-cubuk">
              <Link to={`/projeler/${String(k.bagla.projeId)}`}>CORE projesini aç</Link>
              <Dugme tur="birincil" simge="check" yukleniyor={calisiyor} onClick={bagla}>Bağla</Dugme>
            </div>
          </>
        )}
        {k.eksikler.length > 0 && (
          <div className="tc-pla-bildirim tc-pla-bildirim-hata" role="status">
            <strong>Eksikler</strong>
            <ul className="tc-pla-liste">{k.eksikler.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
        {k.durum === 'alinabilir' && sonuc?.tur !== 'tamam' && (
          <>
            <fieldset className="tc-pla-secim">
              <legend>Proje hangi siparişle açılsın?</legend>
              <label className="tc-pla-secenek">
                <input
                  type="radio" name={`siparis-${String(k.logoKayitNo)}`} value={0} disabled={calisiyor}
                  checked={siparis === null} onChange={() => secilenYaz(0)}
                />
                <span className="tc-pla-firma">Siparişsiz</span>
              </label>
              {k.siparisler.map((s) => (
                <label key={s.siparisId} className="tc-pla-secenek">
                  <input
                    type="radio" name={`siparis-${String(k.logoKayitNo)}`} value={s.siparisId} disabled={!s.onayli || calisiyor}
                    checked={siparis?.siparisId === s.siparisId} onChange={() => secilenYaz(s.siparisId)}
                  />
                  <span className="mono tc-pla-no">{s.no}</span>
                  <span className="tc-pla-firma">{s.firmaAd ?? '—'}</span>
                  {s.onayli ? <Rozet ton="tamam">Onaylı</Rozet> : <Rozet ton="uyari">Taslak, seçilemez</Rozet>}
                </label>
              ))}
            </fieldset>
            <div className="tc-pla-cubuk">
              <span className="tc-pla-soluk">Proje Logo kod ve adıyla açılır; siparişle açılırsa firma ve bitiş siparişten gelir.</span>
              <Dugme tur="birincil" simge="download" yukleniyor={calisiyor} onClick={() => { al(siparis?.siparisId); }}>
                Projeyi aç ve bağla
              </Dugme>
            </div>
          </>
        )}
      </div>
    </Kart>
  );
}

// 4291: arama "Logo'da ara" penceresinde; bu parça sonucu, durumu ve satırın yanında "Al"/"Bağla"yı çizer.
// 4611: secili verilince (Projeler > Logo'da eksik satırından) o Logo kaydının sekmesi ve ayrıntısı açık gelir.
export function ProjeAlmaPaneli({ aranan, secili }: { aranan: string; secili?: number }) {
  const oturum = useOturum();
  const yazabilir = oturum.data?.islemler.includes('projeler.yaz') === true;
  const istemci = useQueryClient();
  const gonder = useGonderim();
  const [sekme, sekmeYaz] = useState<Durum>('alinabilir');
  const [secilen, secilenYaz] = useState<number | null>(secili ?? null);
  const [calisiyor, calisiyorYaz] = useState(false);
  const ayrintiYeri = useRef<HTMLDivElement>(null);
  // Telefonda ayrıntı listenin altında kalır; satıra dokununca görünür olsun.
  useEffect(() => {
    if (secilen !== null && window.matchMedia?.('(max-width: 767px)').matches) ayrintiYeri.current?.scrollIntoView?.({ block: 'start' });
  }, [secilen]);
  const [sonuc, sonucYaz] = useState<{ kayit: number; tur: 'tamam'; c: LogodanProjeCevabi } | { kayit: number; tur: 'hata'; ileti: string } | null>(null);
  const sorgu = useQuery({
    queryKey: ['logo', 'proje-alma', aranan],
    queryFn: () => api.get<LogodanProjeAlmaCevabi>(`/logo/proje-alma?q=${encodeURIComponent(aranan)}`),
    enabled: yazabilir && aranan.length >= ARAMA_EN_AZ,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  useEffect(() => { secilenYaz(secili ?? null); sonucYaz(null); }, [aranan, secili]);
  const seciliDurum = sorgu.data?.durum === 'tamam' ? sorgu.data.kayitlar.find((k) => k.logoKayitNo === secili)?.durum : undefined;
  useEffect(() => { if (seciliDurum !== undefined) sekmeYaz(seciliDurum); }, [seciliDurum]);
  if (oturum.data !== undefined && !yazabilir) {
    return <DurumKutusu durum="hata" mesaj="Logo'dan proje almak için proje yazma yetkisi gerekir." />;
  }

  const kayitlar = sorgu.data?.durum === 'tamam' ? sorgu.data.kayitlar : [];
  const gorunen = kayitlar.filter((k) => k.durum === sekme);
  const acik = kayitlar.find((k) => k.logoKayitNo === secilen) ?? gorunen[0] ?? null;

  const calistir = async (k: LogodanProjeKaydi, yol: string, govde: object) => {
    calisiyorYaz(true);
    try {
      sonucYaz({ kayit: k.logoKayitNo, tur: 'tamam', c: await gonder(yol, govde) });
      void istemci.invalidateQueries({ queryKey: anahtarlar.kok });
    } catch (hata) {
      sonucYaz({ kayit: k.logoKayitNo, tur: 'hata', ileti: hataIletisi(hata, 'Yapılamadı.') });
    }
    calisiyorYaz(false);
  };

  const sutunlar: Sutun<LogodanProjeKaydi>[] = [
    { anahtar: 'kod', baslik: 'Logo kodu', mono: true, kirilmaz: true, hucre: (k) => k.kod },
    { anahtar: 'ad', baslik: 'Proje adı', kartta: true, hucre: (k) => k.ad },
    { anahtar: 'cari', baslik: 'Logo cari', kartta: true, hucre: (k) => k.cariKodu ?? '—' },
    { anahtar: 'siparis', baslik: 'CORE siparişleri', kartta: true, hucre: (k) => (k.siparisler.length === 0 ? '—' : `${String(k.siparisler.length)} sipariş`) },
    {
      anahtar: 'durum', baslik: 'Durum',
      hucre: (k) => (
        <span className="tc-pla-durum">
          <Rozet ton={DURUM_ROZETI[k.durum].ton}>{DURUM_ROZETI[k.durum].metin(k)}</Rozet>
          {k.core !== null && <Link to={`/projeler/${String(k.core.projeId)}`}>CORE'da aç</Link>}
        </span>
      ),
    },
    {
      anahtar: 'al', baslik: '', kirilmaz: true, kartta: true,
      hucre: (k) => {
        const onaylilar = k.siparisler.filter((s) => s.onayli);
        if (sonuc?.kayit === k.logoKayitNo && sonuc.tur === 'tamam') return <Rozet ton="tamam">Alındı</Rozet>;
        if (k.durum === 'bagla') return <span onClick={(o) => o.stopPropagation()}><Dugme simge="check" disabled={calisiyor} onClick={() => { secilenYaz(k.logoKayitNo); void calistir(k, '/logo/proje-alma/bagla', { logoKayitNo: k.logoKayitNo, kod: k.kod }); }}>Bağla</Dugme></span>;
        if (k.durum !== 'alinabilir') return null;
        // Onaylı siparişi yoksa siparişsiz, tek onaylı siparişte o siparişle doğrudan alınır; birden çoksa sipariş seçimi ayrıntıda.
        return (
          <span onClick={(o) => o.stopPropagation()}>
            <Dugme simge="download" disabled={calisiyor} onClick={() => {
              secilenYaz(k.logoKayitNo);
              const tek = onaylilar.length === 1 ? onaylilar[0] : undefined;
              if (onaylilar.length === 0) void calistir(k, '/logo/proje-alma/al', { logoKayitNo: k.logoKayitNo, kod: k.kod });
              else if (tek !== undefined) void calistir(k, '/logo/proje-alma/al', { logoKayitNo: k.logoKayitNo, kod: k.kod, siparisId: tek.siparisId });
            }}>{onaylilar.length > 1 ? 'Al…' : 'Al'}</Dugme>
          </span>
        );
      },
    },
  ];
  const veri = sorgu.data;

  return (
    <section className="tc-pla tc-pla-pencerede">
        <div className="tc-pla-yigin">
          <p className="tc-pla-ipucu">Proje Logo kod ve adıyla açılır: siparişsiz ya da Logo'dan alınmış onaylı siparişiyle; birden çok sipariş varsa seçim aşağıda. CORE'da aynı kodlu proje varsa yalnız bağlanır.</p>
          {sorgu.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Logo\'da aranamadı.')} yenile={() => { void sorgu.refetch(); }} />}
          {veri !== undefined && veri.durum !== 'tamam' && <p className="tc-pla-hata" role="alert">{veri.ileti}</p>}
          {veri?.durum === 'tamam' && (
            <>
              <Sekmeler
                etiket="Logo projeleri"
                sekmeler={SEKMELER.map((s) => ({ ...s, sayi: kayitlar.filter((k) => k.durum === s.anahtar).length }))}
                secili={sekme}
                sec={(s) => { sekmeYaz(s); secilenYaz(null); }}
              />
              <div className="tc-pla-kayitlar">
              <Tablo
                etiket="Logo'da bulunan projeler"
                sutunlar={sutunlar}
                satirlar={gorunen}
                satirAnahtari={(k) => k.logoKayitNo}
                satirSec={(k) => secilenYaz(k.logoKayitNo)}
                bosMesaj="Bu sekmede kayıt yok."
                kip="kayit"
              />
              </div>
            </>
          )}
        </div>
      {acik !== null && (
        <div ref={ayrintiYeri} className="tc-pla-ayrinti">
        <Ayrinti
          key={acik.logoKayitNo}
          k={acik}
          calisiyor={calisiyor}
          sonuc={sonuc?.kayit === acik.logoKayitNo ? sonuc : null}
          al={(siparisId) => { void calistir(acik, '/logo/proje-alma/al', { logoKayitNo: acik.logoKayitNo, kod: acik.kod, ...(siparisId === undefined ? {} : { siparisId }) }); }}
          bagla={() => { void calistir(acik, '/logo/proje-alma/bagla', { logoKayitNo: acik.logoKayitNo, kod: acik.kod }); }}
        />
        </div>
      )}
    </section>
  );
}

// 4291: ayrı sayfa kalktı; eski adres listeye döner (pencere orada).
export function LogodanAl() {
  return <Navigate to="/projeler" replace />;
}
