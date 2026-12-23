import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AcilDurumCevabi } from '#paylasilan/sozlesme/nizamiye.ts';
import { Bant, Dugme, DurumKutusu, Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { NEDEN_ADLARI, adi, kapiZamani, planMetni, sonKayitMetni, tarihSaat } from './gorunum.ts';
import './nizamiye.css';

const Yoklama = () => <td><span className="tc-nz-yoklama" aria-label="Yoklama kutusu" /></td>;

function Liste({ basliklar, bos, children }: { basliklar: readonly string[]; bos: string | null; children: ReactNode }) {
  return (
    <table className="tc-nz-acil-tablo">
      <thead><tr><th>Var</th>{basliklar.map((b) => <th key={b}>{b}</th>)}</tr></thead>
      <tbody>
        {children}
        {bos !== null && <tr><td colSpan={basliklar.length + 1}>{bos}</td></tr>}
      </tbody>
    </table>
  );
}

// Toplanma alanında yoklama listesi: sık tazelenir, A4'e tek tuşla basılır. Personel PDKS dosyasından ya da kart okuyucudan gelir (243 a).
// Kaydı olmayan kişi "içeride değil" sayılmaz: her etkin personel bir grupta adıyla yazılır (NIZ-1).
export function AcilDurum() {
  const veri = useQuery({ queryKey: anahtarlar.acil, queryFn: () => api.get<AcilDurumCevabi>('/nizamiye/acil-durum'), refetchInterval: 15_000 });
  if (veri.data === undefined) {
    return veri.isError ? <DurumKutusu durum="hata" yenile={() => { void veri.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />;
  }
  const { zaman, yazdiran, ziyaretler, personel, belirsiz, cikan, pdksSonAktarim, planOkunamadi } = veri.data;
  const simdi = Date.parse(zaman);
  // Ağ yokken istek hata vermeden bekler; iki durumda da son liste ekranda kalır.
  const yenilenemiyor = veri.isError || veri.fetchStatus === 'paused';

  return (
    <div className="tc-nz tc-nz-acil-sayfa">
      <div className="tc-nz-acil-ust">
        <h1 className="tc-nz-sayfa-baslik"><Simge ad="alert" /> ACİL DURUM: yoklama listesi</h1>
        <Dugme tur="tehlike" boyut="ana" simge="printer" onClick={() => window.print()}>Yazdır</Dugme>
      </div>
      {yenilenemiyor && <Bant ton="hata" baslik="Liste yenilenemiyor">{`Görünen liste ${tarihSaat(zaman)} saatinindir; sonraki giriş ve çıkışlar içinde yok.`}</Bant>}
      <p className="tc-nz-acil-ozet">
        <strong>{`${String(ziyaretler.length)} ziyaretçi, ${pdksSonAktarim === null ? '—' : String(personel.length)} personel içeride görünüyor.`}</strong>
        {belirsiz.length > 0 && <strong>{`${String(belirsiz.length)} personelin içeride olup olmadığı bilinmiyor.`}</strong>}
        <span>{`${tarihSaat(zaman)} · yazdıran ${yazdiran}`}</span>
      </p>
      <p className="tc-nz-soluk">
        {pdksSonAktarim === null
          ? 'Personel giriş kaydı hiç aktarılmadı.'
          : `Personel giriş kaydı son aktarım ${tarihSaat(pdksSonAktarim)}; sonrasındaki giriş ve çıkışlar listede yok.`}
      </p>

      {pdksSonAktarim !== null && (
        <>
          <h2 className="tc-nz-panel-baslik"><Simge ad="users" /> {`İçeride görünen personel (${String(personel.length)})`}</h2>
          <Liste basliklar={['Personel', 'Sicil', 'Giriş']} bos={personel.length === 0 ? 'Giriş kaydına göre içeride personel yok.' : null}>
            {personel.map((p) => (
              <tr key={p.kisiId}>
                <Yoklama />
                <td><strong>{p.ad}</strong></td>
                <td data-etiket="Sicil">{p.sicilNo ?? '—'}</td>
                <td data-etiket="Giriş">{kapiZamani(p.giris, simdi)}</td>
              </tr>
            ))}
          </Liste>
        </>
      )}

      <h2 className="tc-nz-panel-baslik"><Simge ad="user" /> {`Ziyaretçiler (${String(ziyaretler.length)})`}</h2>
      <Liste basliklar={['Ziyaretçi', 'Firma', 'Kart', 'Ev sahibi', 'Neden', 'Giriş', 'Telefon']} bos={ziyaretler.length === 0 ? 'İçeride ziyaretçi yok.' : null}>
        {ziyaretler.map((z) => (
          <tr key={z.id}>
            <Yoklama />
            <td><strong>{adi(z)}</strong>{z.atolye && <span className="tc-nz-soluk"> · atölyede</span>}</td>
            <td data-etiket="Firma">{z.firmaAdi ?? '—'}</td>
            <td data-etiket="Kart" className="tc-nz-kartno">{z.kartNo ?? '—'}</td>
            <td data-etiket="Ev sahibi">{z.evSahibiAd ?? '—'}</td>
            <td data-etiket="Neden">{NEDEN_ADLARI[z.neden]}</td>
            <td data-etiket="Giriş">{kapiZamani(z.giris, simdi)}</td>
            <td data-etiket="Telefon">{z.telefon ?? '—'}</td>
          </tr>
        ))}
      </Liste>

      {belirsiz.length > 0 && (
        <>
          <h2 className="tc-nz-panel-baslik"><Simge ad="alert" /> {`İçeride olup olmadığı bilinmeyen personel (${String(belirsiz.length)})`}</h2>
          <p className="tc-nz-soluk">Bu kişiler için güvenilir giriş kaydı yok; içeride olabilirler. Vardiyada olması gerekenler üsttedir.</p>
          {planOkunamadi && <Bant ton="uyari">Vardiya planı okunamadı; sıralama yalnız ada göredir.</Bant>}
          <Liste basliklar={['Personel', 'Sicil', 'Plan', 'Son kayıt']} bos={null}>
            {belirsiz.map((p) => (
              <tr key={p.kisiId}>
                <Yoklama />
                <td><strong>{p.ad}</strong></td>
                <td data-etiket="Sicil">{p.sicilNo ?? '—'}</td>
                <td data-etiket="Plan">{planMetni(p.plan)}</td>
                <td data-etiket="Son kayıt">{sonKayitMetni(p.sonHareket, simdi)}</td>
              </tr>
            ))}
          </Liste>
        </>
      )}

      {cikan.length > 0 && (
        <>
          <h2 className="tc-nz-panel-baslik"><Simge ad="users" /> {`Çıkış kaydı olan personel (${String(cikan.length)})`}</h2>
          <p className="tc-nz-soluk">Son aktarımdan sonra dönmüş olabilirler.</p>
          <Liste basliklar={['Personel', 'Sicil', 'Çıkış']} bos={null}>
            {cikan.map((p) => (
              <tr key={p.kisiId}>
                <Yoklama />
                <td><strong>{p.ad}</strong></td>
                <td data-etiket="Sicil">{p.sicilNo ?? '—'}</td>
                <td data-etiket="Çıkış">{kapiZamani(p.cikis, simdi)}</td>
              </tr>
            ))}
          </Liste>
        </>
      )}
    </div>
  );
}
