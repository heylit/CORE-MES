import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { NcKutuphaneCevabi, NcProgramCevabi, NcProgramOnRotaBaglaGovdesi, NcProgramYazmaCevabi } from '#paylasilan/sozlesme/proses.ts';
import type { OnRotaCevabi, OnRotaListeCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { DurumKutusu, Dugme, Menu, Rozet, Secim, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { NcFormu, type NcHedefi } from './NcFormu.tsx';
import { NC_DURUM, durumRozeti } from './nc.ts';
import { SINIF_ADI } from './on-rota.ts';
import { ON_ROTA_YOLU } from './yollar.ts';

type Dugum = OnRotaListeCevabi['onRotalar'][number];
type Operasyon = OnRotaCevabi['onRota']['operasyonlar'][number];
type KutuphaneSatiri = NcKutuphaneCevabi['programlar'][number];

const gonderSecenegi = (deneme: { istekKimligi: string; zamanAsimiMs: number; sinyal?: AbortSignal }) =>
  ({ istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}) });

// Düğümün ağacı: kökü bulunur, kökün bütün alt düğümleri liste sırasıyla (sunucu ağaç sırasında verir).
function agac(liste: readonly Dugum[], id: number): Dugum[] {
  const bul = (x: number) => liste.find((d) => d.id === x);
  let kok = bul(id);
  while (kok?.ustId != null) kok = bul(kok.ustId);
  if (kok === undefined) return [];
  const icinde = new Set([kok.id]);
  return liste.filter((d) => {
    if (d.id === kok.id) return true;
    if (d.ustId !== null && icinde.has(d.ustId)) { icinde.add(d.id); return true; }
    return false;
  });
}

const programAdi = (p: Pick<KutuphaneSatiri, 'programKimligi' | 'ad'>) => p.programKimligi ?? p.ad;

// Seçilen programın tamamı okunur; form düzenleme için takım ve aparat listesini ister.
export function ProgramDuzenle({ id, hedef, kapat }: { id: number; hedef: NcHedefi; kapat: () => void }) {
  const sorgu = useQuery({ queryKey: anahtarlar.ncProgram(id), queryFn: () => api.get<NcProgramCevabi>(`/proses/nc-programlari/${String(id)}`) });
  if (sorgu.isPending) return null;
  if (sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />;
  return <NcFormu hedef={{ ...hedef, malzemeNo: sorgu.data.program.malzemeNo }} program={sorgu.data.program} revizyonlar={[]} seciliRevizyon={null} kapat={kapat} />;
}

function OperasyonSatiri({ op, dugum, programlar, bagsizlar, yazabilir, ekle, duzenle, bagla }: {
  op: Operasyon; dugum: Dugum; programlar: readonly KutuphaneSatiri[]; bagsizlar: readonly KutuphaneSatiri[]; yazabilir: boolean;
  ekle: () => void; duzenle: (p: KutuphaneSatiri) => void; bagla: (p: KutuphaneSatiri, bag: boolean) => void;
}) {
  const [secim, secimYaz] = useState('');
  const dis = op.sinif === 'dis';
  const ad = dis ? op.disIslem ?? SINIF_ADI.dis : op.tanim ?? op.operasyonTipi?.ad ?? SINIF_ADI[op.sinif];
  const acik = dugum.durum !== 'aktarildi';
  return (
    <li className="tc-proses-nc-op" data-dis={dis ? '' : undefined} aria-label={`OP ${String(op.opNo)} ${ad}`}>
      <div className="tc-proses-nc-kb">
        <b className="tc-proses-mono">OP {op.opNo}</b>
        <span>{ad}</span>
        <Rozet ton="pasif" gorunum="cizgi">{SINIF_ADI[op.sinif]}</Rozet>
        <span className="tc-proses-nc-eylem">
          {!op.ncGerekir && programlar.length === 0 ? <Rozet ton="pasif" gorunum="cizgi">Program gerekmez</Rozet>
            : programlar.length === 0 ? <Rozet ton="uyari" gorunum="cizgi">Program yok</Rozet>
            : <Rozet ton="tamam" gorunum="cizgi">{programlar.length} program</Rozet>}
        </span>
      </div>
      {programlar.map((p) => (
        <div key={p.id} className="tc-proses-nc-satir" data-durgun="">
          <span className="tc-proses-mono">{programAdi(p)}</span>
          <Rozet ton={durumRozeti(p).ton} gorunum="cizgi">{durumRozeti(p).metin}</Rozet>
          {yazabilir && (
            <span className="tc-proses-nc-eylem">
              <Dugme simge="edit" onClick={() => { duzenle(p); }}>Düzenle</Dugme>
              {acik && (
                <Menu etiket={`${programAdi(p)} için diğer işlemler`} simge="more"
                  ogeler={[{
                    anahtar: 'birak', baslik: 'Operasyondan ayır', simge: 'x', sec: () => { bagla(p, false); },
                    pasif: p.malzeme === null, pasifNedeni: 'Parça kartı olmayan program operasyonsuz kalamaz; başka operasyona bağlayın.',
                  }]} />
              )}
            </span>
          )}
          <small>{p.makine?.kod ?? 'Tezgâh yok'}{p.ad !== programAdi(p) ? ` · ${p.ad}` : ''}</small>
        </div>
      ))}
      {op.ncGerekir && yazabilir && acik && (
        <div className="tc-proses-nc-sec">
          {bagsizlar.length > 0 && (
            <Secim etiket={`OP ${String(op.opNo)} için kütüphaneden seç`} value={secim} bosSecenek="Kütüphaneden program seç"
              onChange={(o) => {
                const p = bagsizlar.find((x) => String(x.id) === o.target.value);
                secimYaz('');
                if (p !== undefined) bagla(p, true);
              }}
              secenekler={bagsizlar.map((p) => ({ deger: String(p.id), baslik: `${programAdi(p)} · ${p.makine?.kod ?? 'tezgâh yok'} · ${NC_DURUM[p.durum].metin}` }))} />
          )}
          <Dugme simge="plus" onClick={ekle}>Yeni program</Dugme>
        </div>
      )}
    </li>
  );
}

// eBOM görünümü (4077 a): ön rotanın ağacı solda, seçili parçanın serbest operasyon dizisi sağda; her tezgâh operasyonuna program
// eklenir ya da kütüphaneden seçilir. Dizi ön rotada yazılır (aynı bilgi iki yerde tutulmaz); aktarılmış ön rota donar.
export function OnRotaNc({ id, sec }: { id: number | null; sec: (id: number | null) => void }) {
  const yetki = useYetki();
  const yazabilir = yetki.var('proses.nc-yaz');
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [form, formYaz] = useState<{ hedef: NcHedefi; programId: number | null } | null>(null);
  const [ayrinti, ayrintiYaz] = useState(false);
  const liste = useQuery({ queryKey: anahtarlar.onRotalar(), queryFn: () => api.get<OnRotaListeCevabi>('/proses/on-rotalar') });
  const kutuphane = useQuery({ queryKey: anahtarlar.ncKutuphanesi(), queryFn: () => api.get<NcKutuphaneCevabi>('/proses/nc-programlari') });
  const ayrintiSorgusu = useQuery({
    queryKey: anahtarlar.onRota(id ?? 0), queryFn: () => api.get<OnRotaCevabi>(`/proses/on-rotalar/${String(id ?? 0)}`), enabled: id !== null,
  });
  if (liste.isPending || kutuphane.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (liste.isError) return <DurumKutusu durum="hata" hata={liste.error} yenile={() => { void liste.refetch(); }} />;
  if (kutuphane.isError) return <DurumKutusu durum="hata" hata={kutuphane.error} yenile={() => { void kutuphane.refetch(); }} />;
  const tumu = liste.data.onRotalar;
  const kokler = tumu.filter((d) => d.ustId === null);
  const dugum = id === null ? undefined : tumu.find((d) => d.id === id);
  const programlar = kutuphane.data.programlar;

  const bagla = (p: KutuphaneSatiri, bag: boolean, opNo: number) => {
    if (dugum === undefined) return;
    const govde: NcProgramOnRotaBaglaGovdesi = { surum: 0, onRota: bag ? { onRotaId: dugum.id, opNo } : null };
    void (async () => {
      try {
        const g = await api.get<NcProgramCevabi>(`/proses/nc-programlari/${String(p.id)}`);
        const istekKimligi = yeniIstekKimligi();
        await tekrarKorumaliGonder((deneme) => api.post<NcProgramYazmaCevabi>(`/proses/nc-programlari/${String(p.id)}/on-rota-bagla`,
          { ...govde, surum: g.program.surum }, gonderSecenegi(deneme)), { istekKimligi });
        await istemci.invalidateQueries({ queryKey: anahtarlar.ncKutuphanesi() });
        void istemci.invalidateQueries({ queryKey: anahtarlar.ncProgram(p.id) });
        bildirim.bildir('tamam', bag ? `${programAdi(p)} OP ${String(opNo)}'e bağlandı.` : `${programAdi(p)} operasyondan ayrıldı.`);
      } catch (e) {
        bildirim.bildir('hata', hataIletisi(e, 'Program bağlanamadı.'));
      }
    })();
  };

  return (
    <>
      <div className="tc-proses-secim">
        <Secim etiket="Ön rota (eBOM)" value={dugum === undefined ? '' : String(agac(tumu, dugum.id)[0]?.id ?? dugum.id)} bosSecenek="Ön rota seçin"
          onChange={(o) => { sec(o.target.value === '' ? null : Number(o.target.value)); ayrintiYaz(false); }}
          secenekler={kokler.map((k) => ({ deger: String(k.id), baslik: `${k.tanim}${k.malzeme === null ? '' : ` · ${k.malzeme.kod}`}` }))} />
      </div>
      {kokler.length === 0 && (
        <p className="tc-proses-not">Henüz ön rota yok. eBOM ağacı ve operasyon dizisi <Link to={ON_ROTA_YOLU}>Ön rota</Link> sayfasında kurulur.</p>
      )}
      {dugum !== undefined && (
        <div className="tc-proses-nc" data-ayrinti={ayrinti ? '' : undefined}>
          <ul className="tc-proses-nc-liste tc-proses-nc-agac" aria-label="eBOM ağacı">
            {agac(tumu, dugum.id).map((d) => {
              const sayi = programlar.filter((p) => p.onRota?.id === d.id && p.durum !== 'eski').length;
              return (
                <li key={d.id}>
                  <button type="button" className="tc-proses-nc-satir" aria-pressed={d.id === dugum.id} onClick={() => { sec(d.id); ayrintiYaz(true); }}>
                    <span className="tc-proses-or-parca" data-seviye={String(Math.min(d.seviye, 5))}>
                      <b>{d.balonNo === null ? '' : `${String(d.balonNo)} · `}{d.tanim}</b>
                    </span>
                    {sayi > 0 && <Rozet ton="tamam" gorunum="cizgi">{sayi} program</Rozet>}
                    <small>{d.malzeme?.kod ?? 'kart yok'} · {d.ozet.operasyon} operasyon{d.durum === 'aktarildi' ? ' · rotaya aktarıldı' : ''}</small>
                  </button>
                </li>
              );
            })}
          </ul>
          <section className="tc-proses-nc-ayrinti" aria-label={`${dugum.tanim} operasyon dizisi`}>
            <div className="tc-proses-nc-kart">
              <div className="tc-proses-nc-kb">
                <Dugme simge="back" className="tc-proses-geri" onClick={() => { ayrintiYaz(false); }}>Ağaç</Dugme>
                <h3 className="tc-proses-nc-ad"><Simge ad="list" /><span>{dugum.tanim}</span></h3>
                {dugum.malzeme === null && <Rozet ton="pasif" gorunum="cizgi">Kart yok</Rozet>}
                <span className="tc-proses-nc-eylem">
                  <Link className="tc-proses-baglanti" to={`${ON_ROTA_YOLU}?id=${String(dugum.id)}`}><Simge ad="edit" />Operasyon ekle ya da sırala</Link>
                </span>
              </div>
              {dugum.durum === 'aktarildi' && (
                <p className="tc-proses-uyari" data-ton="bilgi"><Simge ad="help" />Ön rota rotaya aktarıldı ve dondu; programlar rotadaki operasyonda seçilir.</p>
              )}
              {ayrintiSorgusu.isPending ? <DurumKutusu durum="yukleniyor" />
                : ayrintiSorgusu.isError ? <DurumKutusu durum="hata" hata={ayrintiSorgusu.error} yenile={() => { void ayrintiSorgusu.refetch(); }} />
                : ayrintiSorgusu.data.onRota.operasyonlar.length === 0
                  ? <p className="tc-proses-not">Bu parçanın operasyonu yok; diziyi Ön rota sayfasında kurun.</p>
                  : (
                    <ol className="tc-proses-nc-dizi">
                      {ayrintiSorgusu.data.onRota.operasyonlar.map((op) => (
                        <OperasyonSatiri key={op.opNo} op={op} dugum={dugum} yazabilir={yazabilir}
                          programlar={programlar.filter((p) => p.onRota?.id === dugum.id && p.onRota.opNo === op.opNo)}
                          bagsizlar={programlar.filter((p) => p.onRota === null && p.opNo === null && p.durum !== 'eski'
                            && (p.malzeme === null || dugum.malzeme === null || p.malzeme.no === dugum.malzeme.id))}
                          ekle={() => { formYaz({ programId: null, hedef: { malzemeNo: null, operasyonId: null, onRota: { onRotaId: dugum.id, opNo: op.opNo }, baslik: `${dugum.tanim} · OP ${String(op.opNo)}` } }); }}
                          duzenle={(p) => { formYaz({ programId: p.id, hedef: { malzemeNo: null, operasyonId: null, onRota: null, baslik: `${dugum.tanim} · OP ${String(op.opNo)}` } }); }}
                          bagla={(p, bag) => { bagla(p, bag, op.opNo); }} />
                      ))}
                    </ol>
                  )}
            </div>
          </section>
        </div>
      )}
      {form !== null && (form.programId === null
        ? <NcFormu hedef={form.hedef} program={null} revizyonlar={[]} seciliRevizyon={null} kapat={() => { formYaz(null); }} />
        : <ProgramDuzenle id={form.programId} hedef={form.hedef} kapat={() => { formYaz(null); }} />)}
    </>
  );
}
