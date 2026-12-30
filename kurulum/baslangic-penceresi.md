# Başlangıç penceresi ve masaüstü widget'ı (5645)

Masaüstü widget'ı öteki programların üstünde durur, ama onu açan sayfayla birlikte kapanır. CORE MES kapandıktan sonra da kalsın
diye program küçük bir başlangıç penceresinden açılır: adresi `/baslat`. Tek "Aç" basışı (oturum yoksa "Giriş yap") CORE MES'i ve
widget'ı birlikte getirir. Windows'a program kurulmaz.

## Bilgisayar başına bir kez
1. Chrome ya da Edge ile `https://<sunucu adresi>/baslat` açılır.
2. Masaüstüne kısayol konur. Hedef: `"<tarayıcı yolu>" --app=https://<sunucu adresi>/baslat`. Pencere adres çubuğu olmadan açılır.
   Kısayol istenmezse kişi Profilim > Widget kartındaki "Başlangıç penceresi" düğmesini kullanır; davranış aynıdır.
3. Kısayolla ilk "Aç" basışında CORE MES penceresi gelmezse tarayıcı açılır pencereyi engellemiştir. Tarayıcının site ayarlarında bu
   adrese "Açılır pencereler ve yönlendirmeler: İzin ver" verilir, "Aç"a yeniden basılır.
   Çok bilgisayarda aynı izin kurum ilkesiyle verilir: `PopupsAllowedForUrls` listesine sunucu adresi yazılır.

## Kişi
- Widget kişinin kendi ayarıdır ve varsayılan kapalıdır: Profilim > Widget. Kapalıyken "Aç" yalnız CORE MES'i açar.
- Başlangıç penceresi kapatılmaz, küçültülür; kapatılırsa widget da kapanır.
- Widget'ta basılan sayfa CORE MES penceresinde açılır; pencere kapatılmışsa yeniden gelir.

## Oturum
Kurallar değişmez. Herhangi bir pencereden çıkılınca, oturum bitince ya da başka kişi girince widget kapanır. İstasyonda sekiz saat
hiçbir pencereye dokunulmazsa oturum kapanır; widget'ın kendiliğinden yenilenmesi dokunma sayılmaz.

## Denenmeyen
Kısayolun `--app` seçeneğiyle açılan pencere ve kurum ilkesi Windows'ta denenmedi; ilk kurulumda bir bilgisayarda bakılır.
