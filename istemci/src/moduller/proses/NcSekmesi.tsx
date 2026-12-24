import { useState } from 'react';
import type { ProsesNcProgrami, ProsesOperasyonu, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { Dugme, Menu, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { NcFormu } from './NcFormu.tsx';
import { NcOperasyonaBagla } from './NcOperasyonaBagla.tsx';
import { NC_KONTROL, TUM_REVIZYONLAR, dk, durumRozeti, operasyonGruplari, sureFarki, type OperasyonGrubu } from './nc.ts';

type Pencere = { tur: 'form'; operasyonId: number | null; baslik: string; program: ProsesNcProgrami | null } | { tur: 'bagla'; program: ProsesNcProgrami; baslik: string } | null;

const kapsam = (p: ProsesNcProgrami) => (p.revizyonKodu === null
  ? <Rozet ton="pasif" gorunum="cizgi"><Simge ad="layers" />{TUM_REVIZYONLAR}</Rozet>
  : <Rozet ton="bilgi" gorunum="cizgi">Yalnız Rev {p.revizyonKodu}</Rozet>);

const zaman = (t: string): string => new Date(t).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

// Rotada olmayan program: ne olduğu ve ne yapılacağı tek satırda.
const yerUyarisi = (p: ProsesNcProgrami): string => (p.operasyonDurumu === 'belirsiz'
  ? `Rota sonradan yeniden dizildiği için eski OP ${String(p.opNo)} numarasının hangi operasyon olduğu bilinmiyor.${p.durum === 'onayli' ? ' Onayı sayılmaz; operasyonuna bağlayıp yeniden onaylatın.' : ' Operasyonuna bağlayın.'}`
  : `${p.kalkanAdi ?? 'Operasyonu'} yürürlükteki rotada yok; program hiçbir operasyonda kullanılmaz.`);

function ProgramKarti({ p, grup, seciliRevizyon, yazabilir, onaylayabilir, geri, duzenle, eskiYap, onayla, bagla }: {
  p: ProsesNcProgrami; grup: OperasyonGrubu; seciliRevizyon: string | null; yazabilir: boolean; onaylayabilir: boolean;
  geri: () => void; duzenle: () => void; eskiYap: () => void; onayla: () => void; bagla: () => void;
}) {
  const op: ProsesOperasyonu | null = grup.op;
  const rotada = p.operasyonDurumu === 'rotada';
  const onaylanir = onaylayabilir && rotada && p.durum === 'dogrulandi';
  const baglanir = yazabilir && !rotada && p.durum !== 'eski';
  const durum = durumRozeti(p);
  const fark = sureFarki(p.cevrimSuresiDk, op?.birimSureDk ?? null);
  return (
    <section className="tc-proses-nc-kart" aria-label={`${p.ad} programı`}>
      <div className="tc-proses-nc-kb">
        <Dugme simge="back" className="tc-proses-geri" onClick={geri}>Liste</Dugme>
        <h3 className="tc-proses-nc-ad"><Simge ad="file" /><span>{p.programKimligi ?? p.ad}</span></h3>
        {p.programKimligi === null && <Rozet ton="uyari" gorunum="cizgi">Kimlik yok</Rozet>}
        <Rozet ton={durum.ton} gorunum="cizgi">{durum.metin}</Rozet>
        {kapsam(p)}
        {(yazabilir || onaylanir) && (
          <span className="tc-proses-nc-eylem">
            {onaylanir && <Dugme tur="birincil" simge="check" onClick={onayla}>Onayla</Dugme>}
            {baglanir && <Dugme tur="birincil" simge="layers" onClick={bagla}>Operasyona bağla</Dugme>}
            {yazabilir && <Dugme simge="edit" onClick={duzenle}>Düzenle</Dugme>}
            {yazabilir && (
              <Menu etiket={`${p.ad} için diğer işlemler`} simge="more"
                ogeler={[{ anahtar: 'eski', baslik: 'Eski olarak işaretle', simge: 'x', sec: eskiYap, pasif: p.durum === 'eski', pasifNedeni: 'Program zaten eski.' }]} />
            )}
          </span>
        )}
      </div>
      {!rotada && p.durum !== 'eski' && <p className="tc-proses-uyari" data-ton="uyari"><Simge ad="alert" />{yerUyarisi(p)}</p>}
      {p.genelYerine && (
        <p className="tc-proses-uyari" data-ton="bilgi"><Simge ad="help" />Rev {seciliRevizyon}'ye özel {rotada ? `OP ${String(p.opNo)} kaydı` : 'kayıt'} yok; tüm revizyonlar için yazılan kayıt gösteriliyor.</p>
      )}
      <dl className="tc-proses-alanlar">
        {p.durum === 'onayli' && <div><dt>Onay</dt><dd>{p.onay === null ? 'Onaylayan kayıtlı değil' : `${p.onaylayan ?? '—'} · ${zaman(p.onay)}`}{p.operasyonDurumu === 'belirsiz' && ' (sayılmaz)'}</dd></div>}
        {p.durum === 'dogrulandi' && <div><dt>Onay</dt><dd>{rotada ? 'Üretim müdürü onayı bekliyor' : 'Önce operasyonuna bağlanmalı'}</dd></div>}
        {p.programKimligi !== null && p.programKimligi !== p.ad && <div><dt>Tezgâhtaki ad</dt><dd className="tc-proses-mono">{p.ad}</dd></div>}
        <div><dt>Operasyon</dt><dd>{grup.baslik}</dd></div>
        <div><dt>Tezgâh · kontrol</dt><dd>{p.makine?.kod ?? '—'} · {p.kontrol === null ? '—' : NC_KONTROL[p.kontrol]}</dd></div>
        <div><dt>CAM</dt><dd>{p.camYazilimi ?? '—'}{p.camDosyasi !== null && <><br /><span className="tc-proses-mono">{p.camDosyasi}</span></>}</dd></div>
        <div>
          <dt>Çevrim (CAM / rota)</dt>
          <dd>{dk(p.cevrimSuresiDk)} / {op === null || op.fason ? '—' : dk(op.birimSureDk)} {fark !== null && <Rozet ton="uyari" gorunum="cizgi">{fark}</Rozet>}</dd>
        </div>
        <div className="tc-proses-alan-genis"><dt>Sıfır noktası</dt><dd>{p.sifirNoktasi ?? '—'}</dd></div>
        {p.aciklama !== null && <div className="tc-proses-alan-genis"><dt>Not</dt><dd>{p.aciklama}</dd></div>}
      </dl>
      <h4 className="tc-proses-nc-baslik"><Simge ad="cube" />Bağlama ve aparat</h4>
      {p.aparatlar.length === 0 ? <p className="tc-proses-not">Aparat yazılmadı.</p> : (
        <ul className="tc-proses-satirlar" aria-label="Aparatlar">
          {p.aparatlar.map((a) => (
            <li key={a.kart.id}><span className="tc-proses-mono">{a.kart.kod}</span>{a.kart.ad !== null && <small>{a.kart.ad}</small>}<span>{a.aciklama ?? '—'}</span></li>
          ))}
        </ul>
      )}
      <h4 className="tc-proses-nc-baslik"><Simge ad="tool" />Takım listesi</h4>
      {p.takimlar.length === 0 ? <p className="tc-proses-not">Takım listesi yazılmadı.</p> : (
        <ul className="tc-proses-satirlar tc-proses-takimlar" aria-label="Takım listesi">
          {p.takimlar.map((t) => (
            <li key={t.tNo}>
              <b className="tc-proses-mono">{t.tNo}</b>
              <span><span className="tc-proses-mono">{t.kart.kod}</span>{t.kart.ad !== null && <small>{t.kart.ad}</small>}</span>
              <span>{t.tutucu ?? '—'}</span>
              <span className="tc-proses-mono">{t.cikintiMm === null ? '—' : `${String(Number(t.cikintiMm)).replace('.', ',')} mm`}</span>
              <span>{t.islem ?? '—'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// NC/CAM (3800 A; 3923-5 kendi sayfasında): solda operasyona göre programlar, sağda seçili programın kartı; telefonda önce liste, dokununca kart.
export function NcSekmesi({ veri, eskiYap, onayla }: { veri: ProsesParcaCevabi; eskiYap: (p: ProsesNcProgrami) => void; onayla: (p: ProsesNcProgrami) => void }) {
  const yetki = useYetki();
  const yazabilir = yetki.var('proses.nc-yaz');
  const onaylayabilir = yetki.var('proses.nc-onayla');
  const gruplar = operasyonGruplari(veri.operasyonlar, veri.ncProgramlari);
  const [secilen, secilenYaz] = useState<number | null>(null);
  const [ayrinti, ayrintiYaz] = useState(false);
  const [pencere, pencereYaz] = useState<Pencere>(null);
  const secili = veri.ncProgramlari.find((p) => p.id === secilen) ?? veri.ncProgramlari[0] ?? null;
  const grubu = (p: ProsesNcProgrami): OperasyonGrubu => gruplar.find((g) => g.programlar.includes(p))!;
  const ekle = (g: OperasyonGrubu) => { pencereYaz({ tur: 'form', operasyonId: g.op?.operasyonId ?? null, baslik: g.baslik, program: null }); };

  return (
    <div className="tc-proses-nc" data-ayrinti={ayrinti ? '' : undefined}>
      <div className="tc-proses-nc-liste">
        {gruplar.length === 0 && <p className="tc-proses-not">Yürürlükte rota yok; NC programı rotanın operasyonuna yazılır.</p>}
        {gruplar.map((g) => (
          <section key={g.anahtar} aria-label={g.durum === 'rotada' && g.op !== null ? `OP ${String(g.op.opNo)}` : g.baslik}>
            <h3 className="tc-proses-nc-grup">{g.baslik}</h3>
            {g.programlar.map((p) => (
              <button key={p.id} type="button" className="tc-proses-nc-satir" aria-pressed={secili?.id === p.id}
                onClick={() => { secilenYaz(p.id); ayrintiYaz(true); }}>
                <span className="tc-proses-mono">{p.programKimligi ?? p.ad}</span>
                <Rozet ton={durumRozeti(p).ton} gorunum="cizgi">{durumRozeti(p).metin}</Rozet>
                <small>{p.makine?.kod ?? 'Tezgâh yok'} · {p.takimlar.length} takım · {p.revizyonKodu === null ? TUM_REVIZYONLAR : `Rev ${p.revizyonKodu}`}</small>
              </button>
            ))}
            {g.programlar.length === 0 && (yazabilir
              ? (
                <button type="button" className="tc-proses-nc-satir" data-bos="" onClick={() => { ekle(g); }}>
                  <span><Simge ad="plus" /> Program ekle</span><small>OP {g.op?.opNo} için program yok</small>
                </button>
              )
              : <p className="tc-proses-not">Program yok.</p>)}
            {g.programlar.length > 0 && yazabilir && g.op !== null && !g.op.fason && (
              <Dugme simge="plus" className="tc-proses-nc-ekle" onClick={() => { ekle(g); }}>Program ekle</Dugme>
            )}
          </section>
        ))}
      </div>
      <div className="tc-proses-nc-ayrinti">
        {secili === null
          ? <p className="tc-proses-not">{veri.seciliRevizyon === null ? 'Bu parçada kayıtlı NC programı yok.' : `Rev ${veri.seciliRevizyon} için kayıtlı NC programı yok.`}</p>
          : (
            <ProgramKarti p={secili} grup={grubu(secili)} seciliRevizyon={veri.seciliRevizyon} yazabilir={yazabilir} onaylayabilir={onaylayabilir}
              onayla={() => { onayla(secili); }}
              geri={() => { ayrintiYaz(false); }} duzenle={() => { pencereYaz({ tur: 'form', operasyonId: secili.operasyonId, baslik: grubu(secili).baslik, program: secili }); }}
              bagla={() => { pencereYaz({ tur: 'bagla', program: secili, baslik: grubu(secili).baslik }); }}
              eskiYap={() => { eskiYap(secili); }} />
          )}
      </div>
      {pencere?.tur === 'bagla' && <NcOperasyonaBagla no={veri.malzeme.no} program={pencere.program} baslik={pencere.baslik} operasyonlar={veri.operasyonlar} kapat={() => { pencereYaz(null); }} />}
      {pencere?.tur === 'form' && (
        <NcFormu hedef={{ malzemeNo: veri.malzeme.no, operasyonId: pencere.operasyonId, onRota: null, baslik: `${veri.malzeme.kod} · ${pencere.baslik}` }}
          program={pencere.program}
          revizyonlar={veri.revizyonlar} seciliRevizyon={veri.seciliRevizyon} kapat={() => { pencereYaz(null); }} />
      )}
    </div>
  );
}
