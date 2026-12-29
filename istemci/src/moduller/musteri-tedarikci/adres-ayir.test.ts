import { describe, expect, it } from 'vitest';
import { adresiAyir } from './adres-ayir.ts';

const parca = (m: string) => { const a = adresiAyir(m); return [a.adres, a.ilce, a.il, a.postaKodu]; };

describe('adresiAyir (5502 T12)', () => {
  it.each([
    ['posta kodu, ilçe/il', 'Örnek Mah. 12. Sok. No: 5 16120 Nilüfer/Bursa', ['Örnek Mah. 12. Sok. No: 5', 'Nilüfer', 'Bursa', '16120']],
    ['çok satır ve ülke', 'Örnek Mah.\n12. Sok. No: 5\n34710 Kadıköy / İstanbul / Türkiye', ['Örnek Mah. 12. Sok. No: 5', 'Kadıköy', 'İstanbul', '34710']],
    ['ülke büyük harfle', 'Örnek Cad. No: 3 06370 OSTİM ANKARA TÜRKİYE', ['Örnek Cad. No: 3', 'OSTİM', 'Ankara', '06370']],
    ['il noktasız I ile', 'ORNEK CAD. NO: 3 34710 KADIKOY/ISTANBUL', ['ORNEK CAD. NO: 3', 'KADIKOY', 'İstanbul', '34710']],
    ['posta kodu en sonda', 'Örnek Mah. No: 5 Nilüfer/Bursa 16120', ['Örnek Mah. No: 5', 'Nilüfer', 'Bursa', '16120']],
    ['posta kodu yok', 'Örnek Mah. No: 5 Nilüfer/Bursa', ['Örnek Mah. No: 5', 'Nilüfer', 'Bursa', '']],
    ['çok sözcüklü ilçe, posta kodundan sonra', 'Örnek Cad. 1 16500 Mustafa Kemal Paşa/Bursa', ['Örnek Cad. 1', 'Mustafa Kemal Paşa', 'Bursa', '16500']],
    ['ada numarası beş hane, posta kodu ayrıca yazılı', 'Örnek OSB Ada 12345 Parsel 7 16120 Nilüfer/Bursa', ['Örnek OSB Ada 12345 Parsel 7', 'Nilüfer', 'Bursa', '16120']],
    ['sonda telefon', 'Örnek Mah. No: 5 16120 Nilüfer/Bursa Tel: 0224 000 00 00', ['Örnek Mah. No: 5 Tel: 0224 000 00 00', 'Nilüfer', 'Bursa', '16120']],
    ['sonda telefon ve faks', 'Örnek Mah. No: 5 16120 Nilüfer/Bursa Tel: 0224 000 00 00 Faks: (0224) 000 00 01', ['Örnek Mah. No: 5 Tel: 0224 000 00 00 Faks: (0224) 000 00 01', 'Nilüfer', 'Bursa', '16120']],
    ['sonda telefon, e-posta ve vergi no', 'Örnek Mah. No: 5 16120 Nilüfer/Bursa Tel: 0224 000 00 00 E-posta: ornek@ornek.example Vergi No: 0000000000', ['Örnek Mah. No: 5 Tel: 0224 000 00 00 E-posta: ornek@ornek.example Vergi No: 0000000000', 'Nilüfer', 'Bursa', '16120']],
    ['posta kodundan sonra mahalle', 'Örnek Cad. No: 5 16120 Örnek Mahallesi Nilüfer/Bursa', ['Örnek Cad. No: 5 Örnek Mahallesi', 'Nilüfer', 'Bursa', '16120']],
    ['posta kodu yok, mahalleden sonra ilçe', 'Örnek SOKAĞI Örnek Mahallesi Nilüfer/Bursa', ['Örnek SOKAĞI Örnek Mahallesi', 'Nilüfer', 'Bursa', '']],
    ['virgüllü', 'Örnek Mah. No: 5, 16120, Nilüfer, Bursa', ['Örnek Mah. No: 5', 'Nilüfer', 'Bursa', '16120']],
    ['posta kodu parantezde', 'Örnek Mah. No: 5 (16120) Nilüfer/Bursa', ['Örnek Mah. No: 5', 'Nilüfer', 'Bursa', '16120']],
    ['posta kodu sonda, parantezde', 'Örnek Mah. No: 5 Nilüfer/Bursa (16120)', ['Örnek Mah. No: 5', 'Nilüfer', 'Bursa', '16120']],
    ['posta kodunda ülke öneki', 'Örnek Mah. No: 5 TR-34710 Kadıköy/İstanbul', ['Örnek Mah. No: 5', 'Kadıköy', 'İstanbul', '34710']],
    ['ilin kısa ve şapkalı yazımı', 'Örnek Mah. No: 5 03200 Merkez/Afyon', ['Örnek Mah. No: 5', 'Merkez', 'Afyonkarahisar', '03200']],
    ['şapkalı il', 'Örnek Mah. No: 5 30000 Merkez/Hakkâri', ['Örnek Mah. No: 5', 'Merkez', 'Hakkari', '30000']],
    ['sonda ülke kodu', 'Örnek Mah. No: 5 16120 Nilüfer/Bursa TR', ['Örnek Mah. No: 5', 'Nilüfer', 'Bursa', '16120']],
  ])('%s', (_, metin, beklenen) => { expect(parca(metin)).toEqual(beklenen); });

  it.each([
    ['posta kodu ile il arasında ilçe yoksa ilçe boş', 'Örnek Sanayi Sitesi 16120 Bursa', ['Örnek Sanayi Sitesi', '', 'Bursa', '16120']],
    ['çok sözcüklü ilçenin başı belirsizse adreste kalır', 'Örnek Yolu Mustafa Kemal Paşa/Bursa', ['Örnek Yolu Mustafa Kemal Paşa', '', 'Bursa', '']],
    ['bina numarası posta kodu değildir', 'Örnek Cad. No:12345 Nilüfer/Bursa', ['Örnek Cad. No:12345', 'Nilüfer', 'Bursa', '']],
    ['beş haneli sokak posta kodu değildir', '10023 Sok. No: 5 Çiğli/İzmir', ['10023 Sok. No: 5', 'Çiğli', 'İzmir', '']],
    ['ada numarası posta kodu değildir', 'Örnek OSB Ada 12345 Parsel 7 Nilüfer/Bursa', ['Örnek OSB Ada 12345 Parsel 7', 'Nilüfer', 'Bursa', '']],
    ['ilin plakasıyla başlayan ada numarası da posta kodu değildir', 'Örnek OSB Ada 16345 Parsel 7 Nilüfer/Bursa', ['Örnek OSB Ada 16345 Parsel 7', 'Nilüfer', 'Bursa', '']],
    ['ilin plakasıyla başlamayan beş hane posta kodu değildir', 'Örnek Sitesi 34120 Nilüfer/Bursa', ['Örnek Sitesi 34120', 'Nilüfer', 'Bursa', '']],
    ['mahalle ve sokak adı ilçe değildir', '16120 Örnek Mahallesi/Bursa', ['Örnek Mahallesi', '', 'Bursa', '16120']],
    ['sanayi bölgesi ilçe değildir', 'Örnek Organize Sanayi Bölgesi/Bursa', ['Örnek Organize Sanayi Bölgesi', '', 'Bursa', '']],
    ['telefon posta kodu değildir', 'Örnek Cad. 5 Tel: 0224-12345', ['Örnek Cad. 5 Tel: 0224-12345', '', '', '']],
    ['il adı sonda değilse il değildir', 'Ankara Cad. No: 5 Örnek Mah.', ['Ankara Cad. No: 5 Örnek Mah.', '', '', '']],
    ['tanınmayan il', 'Örnek Str. 5 80331 München', ['Örnek Str. 5 München', '', '', '80331']],
    ['tek adres olamayacak kadar uzun metin', `${'Örnek '.repeat(200)}16120 Nilüfer/Bursa`, [`${'Örnek '.repeat(200)}16120 Nilüfer/Bursa`, '', '', '']],
    ['boş', '  ', ['', '', '', '']],
  ])('emin olunmayan parça ayrılmaz: %s', (_, metin, beklenen) => { expect(parca(metin)).toEqual(beklenen); });
});
