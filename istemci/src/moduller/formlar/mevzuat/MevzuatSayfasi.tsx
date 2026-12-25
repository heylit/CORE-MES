import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { DisKaynakAyrintisi, DisKaynakKontrolu } from '#paylasilan/sozlesme/dis-kaynak.ts';
import { DIS_KAYNAK_TUR_ADLARI, guvenliBaglanti } from '#paylasilan/sozlesme/dis-kaynak-sabitleri.ts';
import { Bant, BilgiListesi, Dugme, DurumKutusu, Kart, Rozet, SayfaBasligi, type RozetTonu } from '../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { tarihMetni, zamanMetni } from '../gorunum.ts';
import { useDisKaynak } from '../veri.ts';
import { KontrolYaz, MetinliKomut, MevzuatBilgisi } from './MevzuatPencereleri.tsx';
import '../formlar.css';

const SONUC: Record<DisKaynakKontrolu['sonuc'], { ad: string; ton: RozetTonu }> = { ayni: { ad: 'Aynı', ton: 'tamam' }, degismis: { ad: 'Değişmiş', ton: 'uyari' }, etki: { ad: 'Etkisi yazıldı', ton: 'bilgi' } };

export function MevzuatSayfasi() {
  const { id } = useParams();
  const q = useDisKaynak(Number(id));
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Kayıt alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Kayıt yükleniyor" />;
  return <Kayit key={q.data.kaynak.id} veri={q.data} />;
}

function Kayit({ veri }: { veri: DisKaynakAyrintisi }) {
  const git = useNavigate();
  const [islem, islemYaz] = useState<'bilgi' | 'kontrol' | 'etki' | 'kaldir' | null>(null);
  const k = veri.kaynak;
  const kaldirildi = k.durum === 'kaldirildi';
  const yazar = veri.hazirlar && !kaldirildi;
  const sonDegisen = veri.kontroller.find((s) => s.sonuc === 'degismis');
  const kapat = () => islemYaz(null);
  // Sunucu yalnız http ve https alır; ekran da aynı süzgeçten geçirir.
  const adres = veri.baglanti === null ? null : guvenliBaglanti(veri.baglanti);
  return (
    <div className="tc-frm-sayfa">
      <SayfaBasligi baslik={k.ad} simge="book" geri={{ etiket: 'Formlar ve Belgeler', yap: () => { void git('/formlar'); } }} alt={[k.numara, DIS_KAYNAK_TUR_ADLARI[k.tur], k.yayin].filter((m) => m !== null).join(' · ')}
        {...(yazar ? {
          birincil: { etiket: 'Kontrol ettim', simge: 'check' as const, yap: () => islemYaz('kontrol') },
          eylemler: [
            { anahtar: 'bilgi', baslik: 'Bilgileri düzenle', simge: 'edit' as const, sec: () => islemYaz('bilgi') },
            { anahtar: 'kaldir', baslik: 'Kaydı kaldır', simge: 'x' as const, sec: () => islemYaz('kaldir') },
          ],
        } : {})} />
      {veri.kaldirma !== null && <Bant ton="hata" rol="note" baslik="Kaldırıldı">{`${veri.kaldirma.neden} (${veri.kaldirma.kaldiran ?? '—'}, ${zamanMetni(veri.kaldirma.zaman)})`}</Bant>}
      {k.etkiBekliyor && (
        <Bant ton="uyari" rol="note" baslik="Metin değişti, etkisi değerlendirilecek" {...(yazar ? { eylem: <Dugme simge="edit" onClick={() => islemYaz('etki')}>Etkisini yaz</Dugme> } : {})}>
          {sonDegisen?.aciklama ?? ''}
        </Bant>
      )}
      {k.gecti && veri.hazirlar && <Bant ton="uyari" rol="note">{`Kontrol günü geçti: ${tarihMetni(k.sonrakiKontrol)}`}</Bant>}
      <div className="tc-frm-belge">
        <Kart>
          <div className="tc-frm-yigin">
            <BilgiListesi satirlar={[
              // Başlık dar ekranda kısalır; tam ad burada okunur.
              ['Ad', k.ad],
              ['Yayımlayan', veri.yayimlayan],
              ['Yayın bilgisi', k.yayin],
              ['İlgili bölümler', veri.bolumAdlari.length === 0 ? 'Bütün şirket' : veri.bolumAdlari.join(', ')],
              ['Kontrol aralığı', k.aralikAy === null ? 'Aralık yok' : `${String(k.aralikAy)} ay`],
              ['Son kontrol', k.sonKontrol === null ? 'Henüz bakılmadı' : tarihMetni(k.sonKontrol)],
              ...(k.sonrakiKontrol === null ? [] : [['Sonraki kontrol', tarihMetni(k.sonrakiKontrol)] as const]),
            ]} />
            {adres === null ? <p className="tc-frm-soluk">Resmî sayfanın bağlantısı yazılmamış.</p>
              : <span className="tc-frm-satir"><a className="tc-dugme tc-dugme-ikincil tc-dugme-normal" href={adres} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Resmî sayfayı aç<span className="tc-gizli-etiket"> (yeni sekmede açılır)</span></a></span>}
          </div>
        </Kart>
        <Kart baslik="Kontroller">
          {veri.kontroller.length === 0 ? <p className="tc-frm-soluk">Henüz kontrol yok.</p> : (
            <ul className="tc-frm-liste">
              {veri.kontroller.map((s) => (
                <li key={s.id} className="tc-frm-kontrol">
                  <span>{tarihMetni(s.tarih)}</span>
                  <Rozet ton={SONUC[s.sonuc].ton}>{SONUC[s.sonuc].ad}</Rozet>
                  <span className="tc-frm-soluk">{s.kisi ?? '—'}</span>
                  {s.aciklama !== null && <span className="tc-frm-belge-not">{s.aciklama}</span>}
                </li>
              ))}
            </ul>
          )}
        </Kart>
      </div>
      {islem === 'bilgi' && <MevzuatBilgisi veri={veri} kapat={kapat} />}
      {islem === 'kontrol' && <KontrolYaz veri={veri} kapat={kapat} />}
      {(islem === 'etki' || islem === 'kaldir') && <MetinliKomut veri={veri} tur={islem} kapat={kapat} />}
    </div>
  );
}
