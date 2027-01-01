# Yönetici kılavuzu

Bu kılavuz okulun Sınıf Pusulası yöneticileri içindir: okulu kuran, hesapları açan, öğrenci kayıtlarıyla ilgilenen ve verileri güvende tutan kişiler. Sunucunun kendisi (kurulum, e-posta ayarları, diskteki yedekler, geri yükleme) bilgi işlem sorumlusu için Sınıf Pusulası deposundaki `docs/OPERATIONS.md` dosyasında anlatılır; bu kılavuz gerektiğinde oraya yönlendirir.

Resimler hayali demo okulundan alınmıştır. İçlerindeki bütün adlar uydurmadır.

Aceleniz mi var? [Yöneticiler için hızlı başlangıç](quick-start-admin.md)'a bakın.

## Yönetim alanı

![Yönetim](../img/tr/admin-home.png)

Giriş yaptıktan sonra **Yönetim** sayfası açılır. En sık yapılan iki iş **Sınıf ekle** ve **Öğretmen hesabı ekle**'dir; kutucuklar bütün bölümleri açar, diğer sayfalarda bunu menü çubuğu yapar (telefonda ya da tablette tek bir **Bölüm** listesidir). Üst çubuktaki **Yardım** bu kılavuzları açar. Telefonda tablolar her satırı, düğmeleri altta olan bir kart olarak gösterir.

Yönetici hesapları **şifreyle** giriş yapar; okul şifreleri kapattıysa (Hesaplar ve davetler altındaki **Şifreler** bölümüne bakın) yöneticiler de herkes gibi e-postayla gönderilen bağlantı ya da kodla giriş yapar. Her iki durumda da yönetici bir geçiş anahtarı ekleyebilir (bkz. **Geçiş anahtarları**). Sınıf modu ve PIN kilidi yalnızca öğretmen hesapları içindir; yönetici hesabı hiçbir zaman PIN ile kilitlenmez. Bu yüzden sınıf cihazında yönetici olarak giriş yapmayın. Yönetici yine de **Profil ve PIN** sayfasında bir PIN belirler: **Bakım**, **Şimdi yedekle** ve **Son yedeği doğrula** işlemlerinden önce bu PIN'i sorar. **Dil**, **Yazı boyutu** ve **Aralıklar** da bu sayfadadır (Sık, Normal ya da Geniş: yönetim sayfalarında tablo ve kartların ne kadar yer kapladığı; düğmeler aynı boyutta kalır). Aynı sayfadaki **Oturumunuzun açık olduğu yerler** bölümü hesabınıza giriş yapılmış tarayıcıları listeler (öğretmenlerdeki bölümle aynıdır: öğretmen kılavuzuna bakın) ve bunların oturumunu tek tek ya da bu cihaz dışında hepsini kapatır; cihaz kaybında kullanın.

## İlk kurulum

İlk yönetici hesabını bilgi işlem sorumlusu sunucuda oluşturur (`admin:create`, bkz. `docs/OPERATIONS.md`); web üzerinden kayıt ve varsayılan bir şifre yoktur. Ardından şu sırayla ilerleyin:

1. **Okul ayarları**: **Okul adı**, **Okul saat dilimi** (listeden seçilir; Europe/Istanbul en üsttedir), **Haftanın ilk günü**, **Yeni hesapların dili** ve hava durumu (aşağıda).
2. **Eğitim yılları ve dönemler**: tarihleriyle **Yeni eğitim yılı**, ardından her dönem için **Dönem ekle**. Dönemler yalnızca takvim ayarıdır. Sonra yılın tatilleri **Okul tatilleri** sayfasında (aşağıda).
3. **Dersler**: İngilizce ve/veya Türkçe adla **Yeni ders**. İki ad da girilirse öğretmenler adı kendi dillerinde görür.
4. **Sınıflar**: **Sınıf ekle** / **Yeni sınıf**: **Sınıf adı** (örneğin 3-A), **Eğitim yılı**, **Sınıf düzeyi** (bir sayı, örneğin 3; 1. ya da 2. sınıf düzeyindeki yeni bir sınıf Basit öğrenci sayfasıyla başlar, öğretmenleri bunu **Sınıf kurulumu → Öğrenci sayfası**'nda değiştirebilir), **Tema** (**Temanın büyük önizlemesini göster** daha büyük bir resim açar), **Saat dilimi** (boş = okulun saat dilimi), **Sesler** ve **Animasyonlar** ile sınıf dili.
5. **Hesaplar**: öğretmen hesaplarını açın (aşağıda).
6. **Ders görevlendirmeleri**: bir sınıfa ve derse **Öğretmen görevlendir**. *Öğretmen bir sınıfı yalnızca o sınıfta bir derse girdiğinde görür.*
7. **Öğrenciler**: sınıfları **Öğrenci aktar** sayfasında e-Okul listeleriyle doldurun (aşağıda); öğretmenler sınıflarını öğrencileri eklenmiş olarak bulur. Öğretmenler kendi sınıflarına da liste aktarabilir (Öğretmen kılavuzu, "Öğrenci listesi aktarma"); siz de **Öğrenciler** sayfasında **Öğrenci ekle** diyebilirsiniz.
8. **Modüller ve medya**: okulun neleri kullanacağına karar verin.

![Okul ayarları](../img/tr/admin-settings.png)

## Hesaplar ve davetler

![Hesaplar](../img/tr/admin-accounts.png)

**Yeni hesap**: **Kullanıcı adı** (3–64 harf, rakam ya da . _ @ -), **Ad**, **E-posta**, **Rol** (Öğretmen ya da Yönetici) ve **Arayüz dili** (kişinin giriş yaptıktan sonra gördüğü dil; profilinden değiştirebilir). Sonra **İlk giriş** yöntemini seçin:

- **Davet bağlantısı (önerilen)**: 7 gün geçerli, tek kullanımlık bir bağlantı. Kişi şifre ya da e-posta giriş bağlantıları arasından seçim yapar (yöneticiler şifre kullanır; okul şifreleri kapattıysa herkes e-posta giriş bağlantılarını kullanır); öğretmenler ardından sınıf PIN'ini belirler. Hesabın e-posta adresi varsa ve okulda e-posta ayarlanmışsa davet, hesabın dilinde e-postayla gönderilir; her zaman **Bağlantıyı kopyala** diyebilir ya da QR kodu gösterebilirsiniz.
- **Geçici şifre**: size yalnızca **bir kez** gösterilir. Kişiye güvenli bir yolla iletin; ilk girişte değiştirmesi gerekir.

Listede her hesabın durumu (**Etkin**, davet kullanılana kadar **Davet bekliyor** ya da **Devre dışı**), PIN belirlenip belirlenmediği, **Şifresini değiştirmeli** ve kişinin nasıl giriş yaptığı (**Giriş: şifre** ya da **Giriş: e-posta bağlantıları**) görünür. İşlemler:

- **Şifreyi sıfırla**: yeni bir geçici şifre; kişinin bütün oturumları kapanır. E-posta bağlantısı kullanan bir hesabı yeniden şifreli girişe döndürür.
- **PIN sil**: bir kişi PIN'ini unuttuğunda. Bütün cihazlarda oturumu kapanır ve yeni bir PIN belirler.
- **Yeni davet bağlantısı** / **Daveti iptal et**.
- **Devre dışı bırak** / **Yeniden etkinleştir**: devre dışı bir kişi giriş yapamaz; kayıtları korunur. Kendinizi devre dışı bırakamazsınız ve en az bir etkin yönetici kalmalıdır.
- **Bir adres, birden fazla hesap.** Bir kişinin aynı adresle bir öğretmen ve bir yönetici hesabı olabilir. O zaman her giriş yolu **hangisiyle** devam edileceğini sorar; her hesap için adını ve rolünü gösteren bir düğme vardır: Google ya da okulun giriş sunucusundan sonra, bir e-posta bağlantısı ya da kodundan sonra (o adresteki bütün hesaplar için tek bir e-posta gider; e-posta hesapların adını vermez) ve bir geçiş anahtarından sonra (bkz. **Geçiş anahtarları**). Son 15 dakikada zaten üç giriş e-postası almış bir hesap bir sonraki e-postaya dahil edilmez; 15 dakika sonra yeniden dahil olur.
- **Düzenle**: ad, e-posta, arayüz dili. E-postayı değiştirmek açık davetleri, giriş ve sıfırlama bağlantılarını ve Google ya da giriş sunucusu bağlantısını iptal eder; yeni adres, kişi ona gönderilen bir davet ya da giriş bağlantısını kullanana kadar doğrulanmamış sayılır. Birisi e-posta kutusunu kaybettiğinde bunu kullanın. Herkes kendi adresini **Profil ve PIN** → **E-posta adresi** bölümünden, yeni adrese gönderilen bir kodla değiştirir; siz de öyle: **Düzenle** penceresinde kendi satırınız adresinizi **Kendi adresinizi profilinizden, yeni adrese gönderilen bir kodla değiştirirsiniz.** notuyla gösterir. Orada yapılan bir yazım hatası, özellikle şifreler kapalıyken, sizi dışarıda bırakabilir.

### Şifreler

![Hesaplar sayfasındaki Şifreler bölümü](../img/tr/admin-passwords.png)

Listenin üstündeki **Şifreler** bölümünde bütün okul için tek bir kural vardır. Normalde öğretmenler şifre ile e-posta giriş bağlantıları arasında seçim yapar, yöneticiler şifre kullanır. **Şifreleri herkes için kapat** dediğinizde şifreler tümüyle kalkar: yöneticiler dahil herkes giriş sayfasına e-posta adresini yazar; kendisine 15 dakika geçerli, tek kullanımlık bir bağlantı ve 6 haneli bir kod gelir. Olmayan bir şifre tahmin edilemez, başka yerde kullanılamaz, başkasına verilemez.

- Düğme ancak okulun e-postası ayarlıysa ve sizinki dahil **etkin her hesabın e-posta adresi varsa** çalışır; o zamana kadar bölüm neyin eksik olduğunu söyler ve adresi eksik hesapların adını gösterir.
- Şifreleri kapattığınız anda sizinki dahil **bütün hesapların şifresi silinir**. Bu geri alınamaz. Oturumu açık olanların oturumu açık kalır; süren bir ders kesilmez.

Şifreleri kapatmak için:

1. **Şifreleri herkes için kapat**'a basın. Açılan pencere şu anda kaç hesabın şifresi olduğunu söyler ve okulun e-postası çalışmazsa ne olacağı konusunda uyarır.

![1. adım: kod gönderilmeden önceki pencere, Kodu bana e-postayla gönder düğmesiyle](../img/tr/admin-passwords-confirm.png)

2. **Kodu bana e-postayla gönder**'e basın. Kendi adresinize 15 dakika geçerli, 6 haneli bir kod gelir. Kodu yazmanız giriş e-postalarının size ulaştığını gösterir; böylece yanlışlıkla kendinizi dışarıda bırakamazsınız.
3. Kodu **6 haneli kod** alanına yazın ve penceredeki **Şifreleri herkes için kapat**'a basın. **Vazgeç** pencereyi kapatır, hiçbir şeyi değiştirmez.

Şifreler kapalıyken:

- Yeni hesap için e-posta adresi zorunludur ve her zaman davet bağlantısı verilir, davet şifre seçeneği sunmaz, **Şifreyi sıfırla** görünmez (bunun yerine **Yeni davet bağlantısı** gönderin) ve bir hesabın e-posta adresi silinemez. Giriş sayfasında şifre alanı bulunmaz.
- **Şifrelere yeniden izin ver** kimseye şifresini geri vermez: herkes e-postayla giriş yaptıktan sonra profilinden (**Bunun yerine şifre kullan**) bir şifre seçebilir ya da siz **Şifreyi sıfırla** ile geçici şifre verirsiniz. O zamana kadar yöneticiler dahil herkes e-postayla giriş yapmayı sürdürür.
- **Okulun e-postası çalışmazsa yöneticiler dahil kimse giriş yapamaz.** O durumda bilgi işlem sorumlusu sunucuda şifrelere yeniden izin verir (`signin:allow-passwords`, bkz. `docs/OPERATIONS.md`) ve bir yöneticiye şifre belirler.

### Telefonla giriş

**Telefonla giriş** sayesinde öğretmen, sınıfın önünde hiçbir şey yazmadan sınıf ekranında giriş yapar: ekranda bir QR kod ve dört karakter görünür; öğretmen QR kodu oturumu açık olan telefonuyla okutur, karakterleri karşılaştırır, PIN'ini telefonda yazar ve onay verir. Adımlar öğretmen kılavuzunda anlatılır.

- Siz **Öğretmenler telefonlarıyla giriş yapabilsin** seçeneğini açana kadar **kapalıdır**. Kapalıyken giriş sayfasında bu düğme görünmez.
- **Önce bilinmesi gereken risk:** biri giriş sayfasını kendi bilgisayarında açıp oradaki kodu bir öğretmene gönderebilir. Öğretmen onay verirse o bilgisayarda öğretmenin hesabı açılır: oradaki kişi öğretmenin gördüğü her şeyi görür, değiştirebilir ve öğrencilerin kalıcı bağlantılarını kopyalayabilir; bu bağlantılar oturum kapatıldıktan sonra da çalışır. Telefon bu konuda uyarır, ama kodun hangi ekrandan geldiğini yalnızca öğretmen bilebilir. Bu yüzden açmadan önce öğretmenlerinize şunu söyleyin: yalnızca başında durduğunuz ekran için “Evet” deyin.
- **Bir öğretmen yanlış ekrana onay verdiyse:** öğretmen diğer tüm cihazlarda oturumunu kapatır, PIN'ini değiştirir ve sınıflarındaki öğrenciler için yeni bağlantı oluşturur (adımlar öğretmen kılavuzunda). Öğretmen bunu hemen yapamıyorsa siz yapın: **Hesaplar**'daki **PIN sil** öğretmenin oturumunu tüm cihazlarda kapatır; **Öğrenciler**'deki **Bağlantı** → **Acil durum** yeni bağlantı oluşturur. Ardından **Denetim kaydı**'ndan, onaydan sonra o hesapla nelerin değiştirildiğine bakın.
- Yönetici hesapları bu yolu ne ekranda ne de telefonda kullanabilir.
- Kapattığınızda henüz sonuçlanmamış bütün kodlar geçersiz olur. Oturumu zaten açık olan ekranlar açık kalır.
- Şifreler açıkken de kapalıyken de çalışır. Telefonun Sınıf Pusulası'nı ekranla aynı adresten açabilmesi gerekir.
- Verilen “Evet” ve “Hayır” yanıtları ile bu ayardaki değişiklikler **Denetim kaydı**'nda yer alır; reddedilen ve başarısız denemeler **Bildirimler**'deki günlük giriş özetinde sayılır.

### Geçiş anahtarları

Öğretmenler ve yöneticiler **Profil ve PIN** → **Geçiş anahtarları** altında **geçiş anahtarı** ekleyip şifre ya da e-posta yerine parmak izi, yüz ya da ekran kilidiyle (giriş sayfasında **Geçiş anahtarıyla giriş yap**) giriş yapabilir. Geçiş anahtarı şifreler açıkken de kapalıyken de çalışır; şifreler kapatıldığında bir yönetici için en hızlı giriş yoludur. E-posta ya da Google ile girişten hemen sonra öğretmen ve yönetici sayfaları bir geçiş anahtarı eklemeyi önerir (**Bir dahaki sefere daha hızlı giriş yapın**).

- Geçiş anahtarı olan hesapta listede **Geçiş anahtarı: 2** yazar.
- **Geçiş anahtarlarını kaldır** (onay için kullanıcı adını yazın) kaybolan ya da çalınan bir cihaz içindir: o hesabın bütün geçiş anahtarları geçersiz olur ve kişinin tüm cihazlarda oturumu kapanır. Kişi başka bir yolla giriş yapıp yenilerini ekler. Kendi hesabınızın anahtarlarını profilinizden tek tek kaldırırsınız.
- Sınıf bilgisayarına kimse geçiş anahtarı eklememelidir; Profil, sınıf ekranı olarak kullanılmış bir bilgisayarda düğmeyi geri tutar.
- Geçiş anahtarları için sitenin bir adı olmalıdır (yalnızca IP adresi değil, bir web adresi); IP adresiyle açılan bir kurulumda sunulmaz.
- **Bir adres, birden fazla hesap.** Geçiş anahtarı tek bir hesaba aittir ve yalnızca o hesabı açar. Aynı doğrulanmış adresi taşıyan ve e-posta bağlantılarıyla giriş yapan başka hesaplar varsa giriş sayfası geçiş anahtarından sonra **hangisiyle** devam edileceğini sorar: hemen açılan, geçiş anahtarının kendi hesabının düğmesi ve **Bu e-posta adresindeki başka bir hesap** (**Size bir giriş bağlantısı göndeririz**). Sayfa öteki hesapların adını vermez, çünkü geçiş anahtarı o posta kutusunu bugün kimin okuduğunu kanıtlamaz. İkinci düğme adrese olağan giriş e-postasını gönderir; kodu (aynı sayfaya yazılır) ya da bağlantısından sonra sayfa, her giriş e-postasından sonra olduğu gibi, adresteki hesapları adı ve rolüyle listeler.

### Google ile giriş

![Giriş sayfasında Google ile giriş ve uyarısı](../img/tr/sign-in-google.png)

Bilgi işlem sorumlusu sunucuda ayarladıysa giriş sayfasında **Google ile giriş yap** düğmesi de görünür. E-posta bağlantılarının yanında ikinci bir giriş yoludur; hesap açmaz: Google yalnızca kişinin, hesabına yazdığınız e-posta adresinin sahibi olduğunu doğrular. Öğretmenler her zaman kullanabilir; yöneticiler yalnızca hesaplarının şifresi yokken (şifreler kapalıyken ya da şifrelere yeniden izin verildikten sonra e-posta bağlantılarıyla girmeyi sürdürüyorlarsa).

- Hesaptaki adres kişinin Google adresi olmalıdır. Adresi başka olan kişi e-posta bağlantılarını kullanmayı sürdürür.
- Bu yolla giriş yapılmış hesapta listede **Google ile giriş kullanıldı** yazar. Hesabın e-posta adresini değiştirirseniz ya da hesabı devre dışı bırakırsanız bu bağ kalkar: sonraki Google girişi yeniden hesaptaki adresle eşleşmelidir.
- Davet edilen bir öğretmen daveti açmadan **Google ile giriş yap**'a basabilir: davet kullanılmış sayılır ve hesabın şifresi olmaz.
- **Bir adres, birden fazla hesap.** Bir kişinin aynı adresle iki hesabı varsa (örneğin bir öğretmen hesabı ve bir yönetici hesabı), Google adresi doğruladıktan sonra giriş **hangisiyle** devam edileceğini sorar: her hesap için adını ve rolünü gösteren bir düğme. Yalnızca Google ile giriş yapabilen hesaplar gösterilir (şifresi olan bir yönetici gösterilmez). Seçilen her hesap aynı Google hesabına bağlanır; bu adresi taşıyan ama başka bir Google hesabına bağlı olan bir hesap gösterilmez.
- Google, kişinin bu siteye ne zaman giriş yaptığını öğrenir. Google'a hiçbir öğrenci verisi gitmez.
- **Ortak bilgisayarda kullanılmaz.** Google ile giriş, o Google hesabını e-postalarıyla birlikte tarayıcıda açık bırakır. Giriş sayfası bunu düğmenin altında söyler; sınıf ekranı olarak kullanılmış bir bilgisayarda ise düğmeyi geri tutar ve e-posta kodunu önerir (**Bu benim kendi bilgisayarım: Google ile girişi göster** düğmeyi yeniden gösterir).

### Herkese açık gizlilik sayfası

![Herkese açık gizlilik sayfası](../img/tr/privacy.png)

Sitenin adresinin sonuna `/privacy` eklendiğinde [Gizlilik](privacy.md) kılavuzu hesap gerekmeden, Türkçe ya da İngilizce açılır. Sınıf Pusulası'nın neleri sakladığını, bunları kimin gördüğünü ve her giriş yolunun neleri gönderdiğini anlatır (Google için: yalnızca e-posta adresi ve Google'ın hesaba verdiği kimlik). Velileri bu sayfaya yönlendirin; bilgi işlem sorumlusu Google ile girişi kaydederken gizlilik politikası bağlantısı olarak bu adres verilmelidir. Sayfada hiçbir okulun adı geçmez: sorular okula yöneltilir.

### Okulun kendi giriş sunucusu

Bilgi işlem sorumlusu, sunucu ayarlarında okula ait bir giriş sunucusunu (herhangi bir OpenID Connect sağlayıcısı, örneğin okulun e-posta sunucusu) bağlayabilir. Giriş sayfası bunu **giriş kartının köşesinde küçük bir simge** olarak, yazısız gösterir; üzerine gelindiğinde adı görünür, ekran okuyucular da adını okur.

- Hesap açmaz: ilk girişte sunucu kişinin, hesabına yazdığınız e-posta adresinin sahibi olduğunu doğrular. Sonrasında site kişiyi o sunucunun ona verdiği kimlik numarasıyla tanır; kişinin o sunucudaki adresi değişse bile. Buradaki hesabın adresini değiştirmek ya da hesabı devre dışı bırakmak bu bağı kaldırır.
- Google'dan farklı olarak, **yöneticiler de kullanabilir**; şifreler açık da olsa kapalı da olsa. Çünkü bu sunucuyu okulun kendisi işletir.
- Bir kişinin aynı adresle birden fazla hesabı varsa (bir öğretmen hesabı ve bir yönetici hesabı), sunucu adresi doğruladıktan sonra giriş, Google ile girişte olduğu gibi hangi hesapla devam edileceğini sorar.
- Simge, sınıf ekranı olarak kullanılmış bir bilgisayarda gösterilmez; nedeni Google ile aynıdır: giriş yapmak o hesabı tarayıcıda açık bırakır.
- Bir hesabın e-posta adresini değiştirirseniz bu yolla yapılacak sonraki giriş yeni adresle eşleşmelidir.

### Hesaplarla ilgili bildirimler

Yönetim alanının üst çubuğundaki zil (bölüm listesindeki **Bildirimler**) e-posta adresi değişikliklerini, günlük giriş özetini ve onayınızı bekleyen temaları gösterir (bkz. [Temalar](#temalar)). Bir adres Profil'de veya **Hesaplar** → **Düzenle** bölümünde değiştirildiğinde bildirimde hesabın adı ve değişiklik zamanı görünür, adresler görünmez. Beklemediğiniz bir değişiklik varsa kimin yaptığını görmek için denetim kaydına bakın (kayıt türü **Hesap**). Hesabın ele geçirilmiş olabileceğini düşünüyorsanız **Devre dışı bırak** ile hesabı kapatın ve **Düzenle** bölümünde doğru adresi girin. Kendi yaptığınız değişiklikler için bildirim almazsınız. Bir hesabın adresi, bildirim henüz okunmadan tekrar değiştirilirse değişiklikler tek bildirimde sayıyla gösterilir. Öğretmenler yönetici bildirimlerini görmez. Bildirimler varsayılan olarak 90 gün saklanır.

Birisi oturum açma bilgilerini değiştirirken ya da erişim verirken (örneğin yeni adres, PIN, geçiş anahtarı, yeni şifre, **Bunun yerine e-posta giriş bağlantılarını kullan**, bir yapay zekâ aracı için **Anahtar oluştur** ya da bir yapay zekâ uygulaması bağlanmak isterken **İzin ver**) istenen mevcut şifrenin de kendi sınırı vardır: bir hesap için beş yanlış denemeden sonra gelen yanlış deneme bu adımı bir dakika, sonra iki, dört dakika diye 30 dakikaya kadar kilitler; bu, hangi cihazdan denenirse denensin geçerlidir. PIN belirleme gibi bazı işlemlerde, son 15 dakika içinde e-posta bağlantısı ya da koduyla, Google, geçiş anahtarı veya giriş sunucusuyla giriş yapılmışsa mevcut şifre istenmez. Doğru şifreyle giriş yapıldığında, e-postayla şifre sıfırlama tamamlandığında veya bir yönetici **Hesaplar** bölümünden şifreyi sıfırladığında bu kilit kalkar.

### Günlük giriş özeti

**Bildirimler**, başarısız girişler, kilitlenmeler veya giriş sınırına takılan istekler varsa okulun yerel saatiyle 07.00'den sonra bir özet gösterir. Dünkü özet ertesi sabah 07.00'den önce hazırlanırsa dünün tarihini taşır; gece yarısından sonraki olaylar bugünün özetine kalır. Geçici sınıf PIN kilitlenmeleri ve on hatalı PIN denemesinden sonra kapatılan oturumlar sayılır; tek tek hatalı PIN denemeleri sayılmaz. Özet, önceki özetten bu yana tamamlanan saatleri kapsar: ilk özet son 24 saati, sonrakiler en fazla yedi günü kapsar.

Özette raporun kapsadığı saat aralığı okulun yerel saatiyle gösterilir. **Kimin giriş yapmayı denediği gösterilmez**; özette şifre, hesap adı, e-posta adresi veya IP adresi yer almaz. Diğer bildirimleri etkilemeden bu bildirimi okundu saymak için **Okundu say** düğmesini kullanın. Okulun e-posta ayarları yapılmışsa ve hesabınızda doğrulanmış bir adres varsa (bir e-postanın gerçekten ulaştığı adres: örneğin e-posta bağlantısı veya kodla giriş yaptıysanız ya da Profil'de bir değişikliği onayladıysanız), sunucu aynı sayıları kendi dilinizde tek bir e-postayla göndermeyi dener; gönderim denenir ama garanti edilmez, bu yüzden asıl kayıt **Bildirimler**'deki bildirimdir. Doğrulanmış adresiniz yoksa bildirimi yine alırsınız. E-postayı **E-postalar** sayfasında (**Günlük giriş özeti**) kapatabilirsiniz; bildirim yine gelir. Bildirilecek bir olay yoksa ne bildirim ne de e-posta gelir. Sınıf Pusulası'na ulaşmadan Cloudflare tarafından engellenen istekler sayılmaz.

### E-postalar

**E-postalar** sayfası, Sınıf Pusulası'nın hesabınıza gönderebileceği bütün e-postaları listeler. Sayfayı **Profil ve PIN** bölümünden (**E-postalar** → **E-postalarınızı seçin**), **Bildirimler** sayfasının altından ya da bir e-postanın altındaki **E-postalarınızı seçin** bağlantısından açabilirsiniz.

- **Seçtiğiniz e-postalar** bölümünde her birinin bir anahtarı vardır ve basar basmaz kaydedilir: **Onay bekleyen tema** (açık; bkz. [Temalar](#temalar)) ve **Günlük giriş özeti** (açık; bkz. [Günlük giriş özeti](#günlük-giriş-özeti)). **Bildirimler** sayfasındaki bildirimler her durumda görünür.
- **Her zaman gönderilenler** bölümü, giriş yapmayı sağlayan ve hesabı koruyan e-postaları listeler: **Giriş bağlantıları ve kodları** (şifre sıfırlama bağlantıları da), **Davet**, **Onay kodları** ve **E-posta adresi değişiklikleri**. Bunlar kapatılamaz.
- Kapatılabilen her e-postanın sonunda **Bu e-postaları durdur** ve **E-postalarınızı seçin** bağlantıları vardır. **Bu e-postaları durdur**, giriş istemeyen ve önce soran kısa bir sayfa açar; o türdeki e-postaları yalnızca oradaki düğme durdurur, bu yüzden bağlantıları kendiliğinden açan bir e-posta süzgeci hiçbir şeyi kapatamaz. Tek tıkla abonelikten çıkmayı (RFC 8058) destekleyen e-posta programları bu e-postalarda kendi düğmelerini gösterir; o düğme de aynı işi yapar. Bu düğmeye e-posta sağlayıcısının kendi sunucuları basar; okulun sitesi Cloudflare’in arkasındaysa (ülke kuralı ya da Access), bilişim sorumlusunun önce `/api/email/stop` adresini geçirmesi gerekir (`docs/OPERATIONS.md` → "Email choices and the stop link"). O zamana kadar bu düğme bir şey yapmaz; e-postadaki bağlantı ise çalışır. Sayfa her zaman aynı yanıtı verir, böylece bir bağlantı bir hesabın var olup olmadığını açığa vurmaz. Bir e-postayı yeniden açmak yalnızca burada, giriş yapmışken mümkündür. Her durdurma denetim kaydına yazılır (**E-postalar, bir e-postadaki bağlantıyla durduruldu**).
- Öğretmenlerin kendi **E-postalar** sayfası vardır: günlük e-posta, ders bitişi e-postası ve tema kararı e-postası (bkz. öğretmen kılavuzu). Başka birinin seçimlerini değiştiremezsiniz.
- Hesabınızda adres yoksa ya da okulun giden e-postası kurulmadıysa sayfanın üstü bunu söyler ve **Profilinizi açın** ya da **Giden e-posta nasıl kurulur** bağlantısını gösterir (bu kılavuzun [E-posta (SMTP)](#e-posta-smtp) bölümü).

## E-posta (SMTP)

Sınıf Pusulası davetler, e-posta giriş bağlantıları, şifre sıfırlama, günlük giriş özetleri ve **E-postalar** sayfasında listelenen diğer e-postalar için e-posta gönderir (bkz. [E-postalar](#e-postalar)). E-posta tarayıcıdan değil, bilgi işlem sorumlusu tarafından sunucuda ayarlanır: sunucunun ayar dosyasında `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` ve `SMTP_FROM` (bkz. `docs/OPERATIONS.md`).

- **465 numaralı port** doğrudan TLS kullanır; **587 numaralı port** (varsayılan) STARTTLS sunmalıdır. Sınıf Pusulası hiçbir zaman şifrelemesiz e-posta göndermez ve e-posta sunucusunun sertifikasını denetler; bu yüzden TLS desteklemeyen bir sunucu çalışmaz.
- **Okul ayarları** e-postanın çalışıp çalışmadığını gösterir: "E-posta ile şifre sıfırlama kullanılabilir" ya da "E-posta ile şifre sıfırlama kapalı (e-posta sunucusu ayarlanmadı)".
- **E-posta yoksa**, e-posta bağlantısıyla giren hesaplar **giriş yapamaz**. **Bakım** bu hesaplar için uyarır; onlara geçici şifre (**Şifreyi sıfırla**) ya da yeni bir davet bağlantısı verin.

## Eğitim yılı ve yeni yıla geçiş

**Eğitim yılları ve dönemler**: tarihleri ve dönemleri düzenleyin, bir yılı **Arşivle**yin. Arşivlenen yıl salt okunurdur: arşivden çıkarılana kadar içindeki hiçbir şey değişemez; raporları erişilebilir kalır.

Yıl sonunda **Bakım** → **Yeni öğretim yılı**'nı kullanın:

1. **Hangi yıldan**, **Yeni yılın adı**, **İlk gün** ve **Son gün**. Bu alanlar eski yılın bir yıl sonrasıyla doldurulmuş gelir; gerekirse değiştirin (tarihlerin takvimi vardır). Düğmelerin altındaki satır neyin eksik olduğunu söyler.
2. Seçin: **Sınıfları yeniden oluştur (sınıf + 1)**, **Aynı öğretmen ve dersleri koru**, **Öğrencileri ilk gün üst sınıfa geçir**, **Eski yılı arşivle (salt okunur)**.
3. **Önizle**. Her sınıf ayrı ayrı kapatılabilir (örneğin mezun olan son sınıf: yeniden oluşturulmaz ve kimse oradan üst sınıfa geçmez) ve yeni adlar değiştirilebilir. Her değişiklikten sonra **Yeniden önizle**.
4. **Yeni yılı başlat**: onaylamak için eski yılın adını yazın. Her şey tek seferde yapılır ve denetim kaydına geçer. Geçmiş öğrencilerle birlikte kalır.

Tek tek sınıflar **Sınıflar** → **Sınıfı üst sınıfa taşı** ile de taşınabilir.

## Okul tatilleri

![Okul tatilleri](../img/tr/admin-holidays.png)

**Okul tatilleri**, her eğitim yılının tatil takvimidir: okulun olmadığı günler. **Eğitim yılı**'nı seçin, sonra:

- **Tatil ekle**: bir ad (İngilizce, Türkçe ya da ikisi; örneğin *Yarıyıl tatili* / *Semester break*), **Başlangıç tarihi** ve **Bitiş tarihi** (tek gün için aynı tarih). Tarihler eğitim yılının içinde olmalıdır. Her satırda **Düzenle** ve **Sil** vardır; silmeden önce sayfada bir kez daha sorulur.
- **Bu eğitim yılına resmî tatilleri ekle**, yılın içine denk gelen sabit tarihli millî tatilleri birer gün olarak ekler: 1 Ocak, 23 Nisan, 1 Mayıs, 19 Mayıs, 15 Temmuz, 30 Ağustos ve 29 Ekim. Takvimde zaten olan gün atlanır; iki kez basmak bir şey eklemez.
- **Ramazan Bayramı ve Kurban Bayramı her yıl başka tarihe denk gelir**, bu yüzden hazır listede yoktur: bakanlığın açıkladığı tarihlerle **Tatil ekle** ile siz ekleyin, yarıyıl tatilini de. Sınıf Pusulası internette hiçbir şey aramaz. Yarım günler desteklenmez.

Tatil neyi değiştirir:

- **Raporlar** tatilleri hiçbir okul günü sayımına katmaz: yoklama kapsamı (kaydedilen gün / okul günü), öğrencinin sınıfta olduğu okul günleri ve okul geneli kullanım raporundaki okul günleri. Yalnızca tatillerden oluşan bir hafta **okul yok** olarak görünür; asla 0 ya da "kaydedilmedi" değil.
- **Günün Yardımcısı** tatil gününde görev almaz.
- **Sınıf ekranında** sakin bir not bugünün tatil olduğunu (adıyla) söyler. Öğretmen yine de **Dersi başlat**'a basabilir, örneğin telafi dersi için; bu ders diğer dersler gibi sayılır, ama o gün alınan yoklama raporun yoklama tablolarında sayılmaz (gün yine okul günü sayılmaz) ve günün yardımcısı olmaz.

Arşivlenen bir yılın tatilleri değiştirilemez. Her değişiklik denetim kaydına geçer.

## Sınıflar ve ders görevlendirmeleri

**Sınıflar**: **Yeni sınıf**, **Sınıfı düzenle** (ad, düzey, tema, saat dilimi, sesler, animasyonlar, sınıf dili ve öğrenci sayfası dili), **Arşivle** (salt okunur; arşivden çıkarılabilir) ve **Sınıfı üst sınıfa taşı** (bütün güncel öğrencileri başka bir eğitim yılındaki bir sınıfa taşır; önce o sınıfı oluşturun).

**Ders görevlendirmeleri**: **Öğretmen görevlendir** (öğretmen, sınıf, ders). Öğretmen bir sınıfa girmeyi bıraktığında **Görevlendirmeyi bitir**: sınıfı artık görmez, ders kayıtları korunur ve raporları yalnızca o dersi verdiği günleri kapsar. **Sona eren görevlendirmeleri göster** eskileri listeler.

## Modüller ve medya

![Modüller ve medya](../img/tr/admin-modules.png)

Sayfanın beş sekmesi vardır: **Modüller**, **Fotoğraf ve medya**, **Varsayılan hedefler**, **Varsayılan başarılar** ve **Nazik sözcükler**.

- **Öğretmen modülleri**: burada kapatılan modüller bütün öğretmenlerden gizlenir. Diğerlerini öğretmenler sınıf ve ders bazında açar ya da kapatır.
- **Okul geneli modüller**: **Süper Konuşmacılar** (varsayılan olarak kapalı). Bkz. [Süper Konuşmacılar kılavuzu](super-speakers.md).
- **Öğrencilerin kendi avatar resimleri** (**Fotoğraf ve medya** sekmesinde, varsayılan olarak kapalı): öğrenciler avatar olarak kendi resimlerini gönderir, her birine bir öğretmen bakar (öğrencinin ya da tanıdığı birinin fotoğrafı olmaz). Sonra öğretmenler bunu sınıf bazında açar. Anahtarların altındaki **Yüklenen avatar resimleri** bölümünde her öğrencinin resmine bir öğretmen gibi bakabilirsiniz; **Yüklenen tüm resimleri sil** (`DELETE PICTURES` yazarak) bekleyen ve onaylanan bütün resimleri hemen siler. Onaylanan resimler diğer yüklemeler gibi yedeklenir; bekleyen resimler hiçbir yedekte ya da dışa aktarımda yer almaz; silinen resim hemen gider, eski yedeklerdeki kopyalar o yedeklerin süresi dolunca gider. Anahtar kapalıyken yüklenen resimleri kimse görmez; onaylananlar yeniden açılınca geri gelir. Listeyi siz yine görürsünüz (yalnızca adlar, resimler olmadan); böylece resimleri kaldırabilir ya da **Bu olmaz** diyebilirsiniz. Listede artık sınıfı olmayan öğrenciler de yer alır, onların resimleri de kaldırılabilir.
- **Fotoğraf, ses, video ve belgeler**: **Öğrenci fotoğrafları**, **Fotoğraf kanıtı**, **Ses kaydı kanıtı** ve **Video kanıtı** **izinler doğrulanana kadar kapalıdır**. Bunları ancak okul velilerin iznini ve KVKK kapsamındaki tutumunu netleştirdikten sonra açın. **Belge kanıtı** (metin, bağlantı ve belgeler) varsayılan olarak açıktır ve kapatılabilir.
- **Video kanıtı** (varsayılan olarak kapalı): öğrenciler ve öğretmenler sayfada video çeker (bilgisayarın, telefonun ya da tabletin kamerasıyla; telefonda ya da tablette kamera uygulaması ikinci bir seçenektir) ya da video ekler (MP4, MOV ya da WebM, en fazla 3 dakika ve varsayılan olarak 90 MB: `UPLOAD_VIDEO_MAX_MB`, en fazla 150; Cloudflare'in 100 MB'lık istek sınırının altında tutulur). Videolarda çoğu zaman çocukların yüzleri ve sesleri olur: bunu yalnızca okulun gerektirdiği izinler alındıysa açın. Kapalıyken düğmeler gizlenir ve sunucu video yüklemelerini reddeder; daha önce eklenen videolar kalır ve aynı kişiler tarafından izlenebilir. Videolar gönderildiği gibi saklanır (sunucu onları yeniden kodlamaz); MP4, MOV ve WebM dosyalarındaki konum ve cihaz etiketleri görüntü değiştirilmeden silinir, ama bazı kameralar konumu yeniden kodlamadan silinemeyecek biçimde saklar. Sayfada **Kaydı başlat** ile çekilen bir videoda konum olmaz; telefonun kamera uygulamasıyla çekilen (**Bunun yerine kamera uygulamasını kullan** ile ya da dosyadan eklenen) bir video o uygulamanın yazdığı gibidir; bu yüzden öğrencilerden **Kaydı başlat** ile çekmelerini, ailelerden de kamera uygulamasının ayarlarında konumu kapatmalarını isteyin. Bir videoyu yalnızca öğrenci, öğretmenleri ve yöneticiler izleyebilir; videolar her öğrencinin yükleme alanından düşer (`UPLOAD_STUDENT_QUOTA_MB`, varsayılan 100 MB: videolar açıkken sunucuda artırın) ve diğer dosyalar gibi yedeklere, dışa aktarmalara ve kalıcı silmeye dahildir. Cloudflare arkasında 100 MB'tan büyük bir yüklemeyi Cloudflare'in kendisi reddeder; bu yüzden orada `UPLOAD_VIDEO_MAX_MB` 100'ün altında kalsın (OPERATIONS'a bakın).
- **Varsayılan hedefler**: **Arşivle** (her satırın sağında) bir varsayılan kategoriyi ya da hedefi bütün sınıflardan kaldırır (öğrencilerin hâlihazırdaki hedefleri korunur); **Geri getir** geri getirir. Öğretmenler de bir varsayılanı yalnızca kendi sınıflarında gizleyebilir. Aynı sekmede, öğrencilerin yazmaya başlamak için dokunabildiği **Varsayılan cümle başlangıçları** da bulunur (bkz. Öğretmen kılavuzu, "Cümle başlangıçları"): **Arşivle** bir başlangıcı okuldaki bütün sınıflardan kaldırır.
- **Varsayılan başarılar**: hazır bir başarıyı bütün sınıflar için arşivleyin ya da geri getirin. Aynı adı taşıyan başarılar düzeylerini de gösterir (örneğin "· Bronz"). Verilmiş başarılar korunur.
- **Nazik sözcükler**: bütün okul için **Engellenen sözcükler** ve **İzin verilen sözcükler** (satır başına bir; izin verilen sözcük her zaman kazanır) ve bir hedefin ne kadar uzun olması gerektiği (**Bir hedefte en az sözcük**, varsayılan 3, ve **Bir hedefte en az harf**, varsayılan 12).

*Bir modülü kapatmak onu gizler ama tüm verilerini korur.*

![Modüller ve medya: yüklenen avatar resimleriyle Fotoğraf ve medya sekmesi](../img/tr/admin-media.png)

**Öğretmenlerin karakter resmi yüklemesi** ayrı bir anahtardır ve varsayılan olarak kapalıdır.
Öğretmen, her Sınıf Puanları resminde gerçek bir çocuk ya da kamuya mal olmamış bir kişi olmadığını ve
resmi sınıfta kullanma hakkı olduğunu onaylar. **Sınıf Puanları karakter resimleri → Karakter
resimlerini listele** bölümünde resimlerin adlarını ve sahiplerini görebilir (resimlerin kendisi
gösterilmez), yüklemeler kapalı olsa da resim silebilirsiniz. Listede öğretmenlerin yüklediği
resimler yer alır; her öğretmende bulunan hazır karakterleri de görmek için **Hazır resimleri
göster** anahtarını açın. Yüklemeyi kapatmak kullanılan resimleri gizlemez.

## Temalar

![Tema içe aktarmak](../img/tr/admin-themes.png)

Tema; sınıf ekranının, öğrenci sayfalarının ve Süper Konuşmacılar panosunun renklerini, yazılarını, biçimlerini, maskotunu, resimlerini, seslerini ve kutlamalarını belirler. **Temalar** sayfası **Hazır temalar**'ı (**Önizle** ile) ve okulunuzun içe aktardığı temaları listeler. Öğretmenler sınıfları için temayı Sınıf ayarları'ndan seçer; siz de **Sınıflar** sayfasından ve Süper Konuşmacılar panosu için seçebilirsiniz.

Bir tema **resimli paket (.cctheme)** ya da **renk paketi (.json)** olarak gelebilir. Resimli paket kendi sabit resimlerini içerebilir. Renk paketi renkleri, yazıları, biçimleri, çerçeveleri, hareketleri ve sesleri değiştirir ama hazır temanın resimlerini kullanır. Her iki biçim de program çalıştıramaz veya başka bir siteden resim alamaz.

### Kendi sürümünüzü yapın

**Hazır temalar** bölümünde **Kendi sürümümü yap**'ı seçin. Görünümü hemen düzenleyebilirsiniz. Kopya, hazır temanın resimlerini ücretsiz kullanır ve hazır temayı değiştirmez. Yeni renkler deneyebilir veya temaya başka bir ad verebilirsiniz. Sıfırlarsanız başladığınız görünüme dönersiniz. **Taslak olarak kaydet**'i seçin. Hazır olduğunda **Temalar** sayfasından inceleyip yayımlayın. Aynı temadan dilediğiniz zaman yeni bir kopya yapabilirsiniz. **Resimleri değiştir** isteğe bağlıdır.

### Resimli tema hazırlama

**Yönetim → Temalar** sayfasında bir tema çalışması başlatıp hazır temayı seçin; maskotu, sahneyi ve çizim tarzını anlatın. Renk paketi eklemek isteğe bağlıdır.
İsterseniz **Yönetim → Asistan** sayfasına “Sonbahar ormanında bir tilki teması hazırla” yazın. Asistan renkleri,
çerçeveyi ve sesleri tasarlar; bir grup resim oluşturmadan önce onay ister. Okul her resim için ücret öder.
Önce maskotun durduğu pozu hazırlayın. Diğer pozları, sahneyi ve kalan resimleri istemeden önce
**Resimlere bak** bağlantısından maskotu inceleyin. Asistanınızın modeli resim denemesini geçtiyse hazır tema resimleri veya yapay zekâyla oluşturulan resimler hakkında görüşünü sorabilirsiniz. Temanın adını yazmanız yeterli; kimlik numarası gerekmez. Yüklenen ya da reddedilen resimleri göremez; inceleme sırasında yeni resim oluşturmaz veya bir şey kaydetmez. Temayı hazırladığınız sayfada
taslak olarak kaydedin. Önizleme ve yayımlama işlemlerini **Yönetim → Temalar** sayfasında kendiniz yapın.
Tema çalışması son değişiklikten 30 gün sonra silinir; kaydedilen taslak ayrı tutulur.

Okulun doğrulanmış resim sağlayıcısına resim tarifleri, renkler ve gerektiğinde yalnızca bu çalışmada daha önce
oluşturulan resimler gönderilir. Tema anahtarı, adı ve açıklaması, yüklenen dosyalar ve okul verileri gönderilmez. Tariflerde
çocukların, çalışanların, sınıfların veya okulun adlarını kullanmayın.

**Resimli paketi içe aktarın ve yayımlayın**

1. **Tema içe aktar** bölümünden bir `.cctheme` dosyası seçin. **Yeni tema olarak** seçeneğini ya da değiştireceğiniz temanın anahtarını seçip **Taslak olarak içe aktar**'a basın. Yeni sürüm yayımlanana kadar kullandığınız sürüm değişmez. Paket kabul edilmezse denetim sonucu sorunu ve varsa ilgili resim alanını gösterir.
2. **Önizle**'de **Sakin**, **Dengeli** ve **Tam** düzeylerini deneyin. Sınıf ekranını, öğrenci sayfasını, Süper Konuşmacılar panosunu, maskotu ve kutlamayı inceleyin. Resimlerin çocuklara uygun olduğunu, kimlik belirleyici bilgi içermediğini ve okulun bu resimleri kullanma izni olduğunu doğrulayın.
3. İnceleme kutusunu işaretleyip **… sürümü yayımla**'ya basın. Yalnızca onayladığınız sürüm kullanıma açılır. **Kapat**, temayı yayından kaldırır ancak daha önce indirilen dosyaları geri alamaz. İçe aktarılmış paketi **Dışa aktar** ile, hazır temayı **Tema paketini dışa aktar** ile indirin. Yeni bir sürüm inceleme beklerken önizleme ve dışa aktarma düğmelerinde hem yayımlanan hem de bekleyen sürümün numarası gösterilir. Resimler yükleme alanından yer kullanır ve tam yerel yedeklere alınır.

![Resimli tema sürümünü inceleme ve yayımlama](../img/tr/admin-theme-bundle.png)

**Renk paketini içe aktarın**

1. **Tema içe aktar** altında bir **.json** tema dosyası seçin ya da metnini **Tema paketi (JSON)** kutusuna yapıştırın ve **Paketi denetle**'ye basın.
2. **Denetim sonucu** hataları (örneğin arka planı üzerinde okunamayacak kadar soluk bir yazı rengi ya da fazla uzun veya fazla yüksek bir ses: dosyada ya da metin kutusunda düzeltip yeniden denetleyin) ve **Notlar**'ı listeler. Notlar kaydetmenize engel değildir. Henüz hiçbir şey kaydedilmemiştir.
3. Önizlemeye bakın: **Sınıf ekranı**, **Öğrenci sayfası**, **Süper Konuşmacılar panosu**, **Kutlama** (**Kutlamayı oynat**), maskot ve resimler, **Sesler** (hepsini dinleyin) ve **Karşıtlık** (her renk çifti oranıyla).
4. **Taslak olarak kaydet**. Taslak yalnızca önizlenebilir. Beğendiğinizde listede **Aç**'a basın: öğretmenler temayı artık seçebilir. **Kayıtlı "…" temasının yerine koy** aynı anahtarla zaten kayıtlı bir temayı günceller.

**Yeni tema resimleri yapın**

1. **Yeni tema yap** altında **Temanızı anlatın**'ı seçin. Fikrinizi yazın, açık veya koyu görünümü seçin ve dilerseniz maskotu ya da mekânı tarif edin. Açıklamaya kişi, sınıf veya okul adı yazmayın. Okulun sohbet modeli yoksa önce **Asistan bağlantıları**'nı açın. Tasarımı inceleyin. Önce maskot için bir resmi, ardından kalan resimler için tek bir isteği onaylayın. Resimler hazır olana kadar bu sayfayı açık tutun ya da hazır olunca temayı yeniden açın. Taslak o zaman kaydedilir. **Diğer seçenekler**, elinde eksiksiz bir JSON tema dosyası olan yöneticiler içindir. Tek tek değişiklik yapmak için aşağıdaki resim düzenleyicisini de kullanabilirsiniz.
2. Başka pozlar satın almadan önce kendi **Dinlenen maskot** resminizi hazırlayıp inceleyin. Çizimleri bu resim olmadan da yapabilirsiniz. Onay ekranında **Gönderilen isteği göster** ile isteklerin tam metnine bakın ve ödeme yapmayı onaylamadan önce resim sayısını kontrol edin. Örnek resim gönderilmeyecekse onay ekranında belirtilir; yüklediğiniz resimler örnek olarak asla gönderilmez.
3. Resim kartında **Yeniden dene**'yi kullanın veya önce yeni denemeyi yönlendirmek için bir ek tarif yazıp **Ek tarifi kaydet**'e basın. Okulun kullanma hakkı olan bir PNG, JPEG veya WebP dosyanız varsa **Resim yükle**'yi de kullanabilirsiniz. **Kendi resmi**, **Hazır temanın resmi** veya **Resim yok** seçeneklerinden birini seçin. Bir resim birden fazla kez kabul edilmezse kart, nedeni ve her denemenin resim hakkından düştüğünü açıklar. Adım adım ilerlediğiniz sayfada **Resimleri değiştir**’i, Asistan’da **Resim seçeneklerini aç**’ı seçin. Ek tarifi değiştirmek, **Hazır temanın resmi** ya da **Resim yok** seçeneğini seçmek veya **Resim yükle**’yi kullanmak hakkınızdan düşmez. Kart dokusu sade bir yüzeydir. Asistan bu resim için ek tarif kabul etmez. Daha önce kaydedilmiş ek tarifler de gönderilmez. Çizim kenardan taşmışsa bir sonraki istek daha küçük bir çizim ister. **Yap**'a basmadan önce **Gönderilen isteği göster** ile okuyabilirsiniz. Toplu yapım, **Hazır temanın resmi** veya **Resim yok** seçilen alanları atlar. İki seçim de hakkınızdan düşmeden o resmin uyarısını kapatır. Dinlenen maskotun kendi resmi varsa kendi resmi olmayan pozlarda o resim kullanılır. Hiçbir pozun kendi resmi yoksa **Resim yok** seçimi ve başka temalardan alınan resimler değişmez. Yalnızca dinlenen maskotun kendi resmi yokken başka bir pozun kendi resmi varsa beş pozda da hazır temanın maskotu kullanılır. Başka bir poz için resim hakkınızı kullanmadan önce maskotunuzun dinlenme pozunu yapın veya yükleyin. Diğer çizimleri bu resim olmadan da yapabilirsiniz. Sağlayıcıdan gelen son reddedilen resim açılabiliyorsa çalışma sayfasında küçük bir önizlemesi kalır. Bunu yalnızca yöneticiler görebilir; resim temada kullanılmaz.
4. Aynı anda en fazla üç resim yapılabilir. **Durdur** yalnızca sırada bekleyenleri kaldırır; gönderilmiş resimler yine haktan düşer. Uygulama yeniden başlarsa bekleyen resimler hakkınızdan düşmeden iptal edilir. Yapımına başlanmış bir resim hakkınızdan düşebilir; uygulama isteği tekrar göndermez. Tüm set, yeniden denemeler hariç 24 resim gerektirir (koyu temada bir eksik); yeniden denemeler de sayılır. Boş ve dolu sayaç parçaları aynı isteğe eklenebilir. Boş parça başarısız olursa dolu parça için istek gönderilmez ve ücret alınmaz. Varsayılan sınır kişi başına günde 60 resimdir. Kalan hakkınızı kontrol edin; ayarlar için [Tema resimleri](#tema-resimleri) bölümüne bakın.
5. Tariflerdeki ve ek tariflerdeki değişiklikleri kaydedin, **Canlı önizlemeye git** ile temayı inceleyin, sonra **Taslak olarak kaydet**'i seçin. Bu işlem temayı yayımlamaz. Kaydedilen taslağı **Temalar**'da inceleyin; yalnızca o sürümü kullanıma açmak için inceleme kutusunu işaretleyip **… sürümü yayımla**'ya kendiniz basın. Tema çalışması artık yoksa kayıtlı resimli temayı **Bu temayı değiştir** ile yeniden açabilirsiniz. Bu resimler yüklenmiş sayılır ve sağlayıcıya gönderilmez. Yeni resim yapmadan önce başlangıç tariflerini gözden geçirin.

Asistan’da **Dinlenen maskot** için **Hazır temanın resmi** veya **Resim yok** seçerseniz diğer resimlere geçersiniz. Yapılacak resim kalmadıysa temanızı kaydedebilirsiniz. Bir temayı kopyaladığınızda hazır temanın ek kutlama resimleri, yalnızca üç kutlama kartında da hazır temanın resimleri seçiliyse kalır.

### Resim satın almadan görünümü değiştirme

Kayıtlı bir temanın yanındaki **Bu temayı değiştir** düğmesini, tasarımda veya tema çalışmasında ise **Görünümü değiştir** düğmesini kullanın. **Renkler** bölümünde ana rengi değiştirin. **Sesler** bölümünde bir çalgı seçip dinleyin. Sınıf önizlemesi ayarların yanındadır; telefonda başlığına dokunarak kapatabilirsiniz. Ayrıntılı seçenekler için **Tüm ayarlar**'ı açın.

Değişiklikler çalışma kopyasına kaydedilir. Bitmemiş bir ayar diğer değişikliklerin kaydedilmesini engellemez. Resimler hazırlanırken düzenleyiciyi açarsanız **Taslak olarak kaydet** düğmesine siz basarsınız. İlk resmi sipariş ettikten sonra görünümü değiştirdiyseniz oturumu kapatıp yeniden açtığınızda veya başka bir cihaz kullandığınızda da kaydetmeniz gerekir. Asistan'da devam ettiğinizde de bu kural geçerli. Yalnızca Asistan'da onayladığınız değişiklikler için ayrıca kaydetmeniz gerekmez. Düzenleyiciyi kapatmak temayı taslak olarak kaydetmez. Bir renk okumayı zorlaştırırsa önerilerden birini seçin veya başka bir renk deneyin. Bir değişikliği **Geri al** ile geri çevirebilirsiniz. **Yazarak değiştir**, okulun sohbet modelinden öneri alır. Önce karşılaştırın, sonra isterseniz **Uygula**'yı seçin. Bunlar yeni resim üretmez ve mevcut resimleri değiştirmez. Temayı taslak olarak kaydedin, ardından kullanıma açmadan önce inceleyin. Bir öğretmenin temasını değiştiremezsiniz; değişiklik gerekiyorsa notla geri gönderin.

**Dar ekranda** örnek kürsü bir sıralama listesi olarak görünür. Karşıtlık tablosunda sonuçlar başlıklarının altına geçebilir. Yeni sınıf eklerken büyük tema önizlemesinde örnek öğrencinin adı ayrı bir satırda görünür.

**Önizlemede neler görünür?** **Sahne, çerçeveler, arka plan animasyonu ve setler** altında resimlerin hangi hazır temadan geldiğini, kutuların nasıl çerçevelendiğini, arka planda süzülen resimler olup olmadığını, başarıların çevresindeki çerçeveyi ve avatar seçicide önce gösterilen avatar ailelerini görürsünüz. Sınıf ekranını süzülen resimlerle ve onlarsız görmek için **Hareket açık** ve **Hareket kapalı** düğmelerini kullanın: sınıfın **Animasyonlar** anahtarı kapalıysa ya da cihaz az hareket istiyorsa bu resimler sınıfta gösterilmez. Ekrandaki yazılar düz kartların üzerinde ya da hiçbir resmin örtmediği boş yerlerde durur. Çocukların seçtiği avatarlar temayla asla değişmez. Yeni bir temayı bütün sınıflar için açmadan önce sınıf ekranının kendisinde de deneyin.

**Karşılaşabileceğiniz notlar.** Hazır temanın bazı resimleri yazıların altında kalır: sayfa deseni, kartların dokusu ve üst çubuktaki resim. Yeni temanın yazıları bunlardan birinin üzerinde zor okunacaksa o resim kullanılmaz, yeri düz kalır ve bir not bunu söyler. Bir tema **koyu renkli** de olabilir: koyu kartlar üzerinde açık renk yazı. Sahnesi ve maskotu yine parlak renklerini korur, bu yüzden önizlemeye dikkatle bakın. Eski bir sürüm için hazırlanmış bir dosyada çizimler, eski tür bir çerçeve ya da yağan kar bulunabilir; bunlar alınmaz ve bir not bunu belirtir. Böyle bir dosya bugünkü altı hazır temadan birini kullanmalıdır, yoksa denetim hata verir.

**Temanın sesleri.** Bir paket seslerin **çalgısını** (sade tonlar, çanlar, marimba, rüzgâr çanları ya da müzik kutusu), ne kadar tiz, yüksek ve hızlı olacağını seçebilir; dersin başlaması ya da sürenin bitmesi gibi anlar için kendi kısa seslerini de getirebilir. Önizleme **Çalgı: …** diye yazar ve her sesi çalar. Bir sesin çalıp çalmayacağına ve ne kadar yüksek çalacağına her zaman sınıfın ses düzeyi ve ses anahtarları karar verir.

**Altı hazır temanın** her birinin kendi boyama resimleri, çerçeveleri ve sesleri vardır:

- **Kâşif** (varsayılan): tepelerin arasında bir kamp yeri, pusula kâşifi Compy, yırtık kâğıt kenarlı ve dikişli kutular, arada bir ekrandan geçen bir kâğıt uçak, bir yaprak ve bir kuş, bir de sıcak bir marimba.
- **Derin Deniz**: bir mercan resifi, kaplumbağa Deniz, dalgalı kenarlı kutular, sınıf sayacı doldukça açılıp incisini gösteren deniz kabukları, yavaşça yükselen kabarcıklar ve pes, yumuşak rüzgâr çanları.
- **Futbol Günü**: güneşli bir günde bir okul sahası, kaleci eldivenli kirpi Bramble, hafif dalgalı kenarlı ve dikişli bir ders kutusu, sınıf sayacı doldukça kaleye giren toplar, arada bir süzülerek geçen bir kelebek, bir papatya ve bir yaprak, bir de hızlı bir marimba.
- **Arena**: yumuşak ve kıvrımlı kenarlıkları olan rengârenk bir oyun pisti, yaprak kulaklı koşucu Tavi, düz kenarlı kutular, ders akışının çevresinde saha çizgisi gibi kesik çizgiler, zamanlayıcının köşesinde yumuşak bir tampon, sınıf sayacı doldukça yuvalarına oturan tekerlekler, arada bir ekrandan geçen bir tohum, bir top ve bir esinti, bir de skor tabelasını andıran kısa zil sesleri.
- **Pop Sahnesi**: kadife perdeli, sıcacık ışıklı bir konser sahnesi, şarkıcı tavşan Luma, zamanlayıcının içinde ince bir çizgi ve ders kutusunun bir köşesinde küçük bir parıltı bulunan düz kenarlı kutular, sınıf sayacı doldukça yıldıza dönüşen lambalar, yavaşça geçen bir fiyonk, bir kalp ve bir ışıltı, bir de berrak, küçük çanlar.
- **Çilekli Süt**: gökkuşaklı pembe bir çayır ve çilek fideleri, sarı fiyonklu tavşan Pamuk, kenarları pasta kreması gibi dalgalı kutular, ders kutusu ile zamanlayıcının çevresinde şeker çubuğu çizgisi, köşelerde küçük yıldızlar, sınıf sayacı doldukça çileğe dönüşen çiçekler, arada bir süzülerek geçen bir papatya, bir kalp ve bir ışıltı, bir de yumuşak bir müzik kutusu.

**Resimler nerede görünür?** Süzülen resimler yalnızca sınıf ekranındadır. Sahne, Süper Konuşmacılar panosunun ve telefon dışındaki cihazlarda puanlayıcı ekranının arkasında da yer alır. Öğrencilerin kendi sayfalarında üstte sahneden bir şerit ve temanın soluk deseni görünür. Öğretmen ve yönetici sayfaları Kâşif'in renklerini ve desenini kullanır, sahne göstermez. Daha sakin bir ekrana ihtiyaç duyan sınıflar için her temada, sınıfın **Sınıf ekranı** ayarlarındaki **Sade görünüm** anahtarı kullanılabilir.

**Öğretmenlerden gelen tema taslakları.** Bir öğretmen asistanından bir tema tasarlamasını ve onu taslak olarak kaydetmesini isteyebilir ([Asistan sohbeti](#asistan-sohbeti)). Böyle bir taslak listede **Öneren** ve öğretmenin adıyla görünür. Kendiliğinden hiçbir zaman açılmaz ya da bir sınıfa verilmez: **Önizle**'ye bakın, gerekirse öğretmenle konuşun, sonra **Aç** ya da **Sil**'e basın. Bir öğretmenin en çok 5 taslağı, tüm öğretmenlerin toplamda en çok 10 taslağı bekleyebilir; öğretmenlerin bekleyen taslakları sizin içe aktarabileceğiniz tema sayısından düşülmez.

**Öneriler e-postayla gelir.** Bir öğretmen bir tema önerdiğinde her yönetici **Bildirimler** sayfasında bir bildirim alır ("… bir tema önerdi"; temanın adı ve hâlâ bekleyip beklemediği de yazar). Hesabınızda bir e-posta adresi varsa ve okul e-posta gönderebiliyorsa ayrıca bir e-posta gelir: temanın adı, öğretmenin adı ve **Taslağı aç** düğmesi. Düğme **Temalar** sayfasını taslağın önizlemesi açık olarak açar; önizlemenin başlığının yanında taslağın **Aç** ve **Sil** düğmeleri durur (gerekirse önce giriş yaparsınız). E-postada paket ya da resim asla yer almaz. Bekleyen her taslak için tek bir e-posta gelir, her değişiklik için değil. E-postaları **E-postalar** sayfasındaki **Onay bekleyen tema** anahtarıyla kapatıp açabilirsiniz (bkz. [E-postalar](#e-postalar)); bildirim her durumda görünür. Bir öğretmenin taslağını **Aç** ile açtığınızda öğretmen temasının onaylandığını, bekleyen bir taslağı **Sil** ile sildiğinizde onaylanmadığını bir bildirimle ve (kapatmadıysa) bir e-postayla öğrenir. Kendi taslaklarınız için hiçbir şey gönderilmez.

![Öneren öğretmenin adıyla bir tema taslağı](../img/tr/admin-theme-draft.png)

Listede: **Kapat** temayı yeni seçimlerden kaldırır (onu kullanan sınıflar seçimlerini korur ve tema yeniden açılınca tekrar gösterir), **Dışa aktar** paketini paylaşmak ya da değiştirmek için indirir, **Sil** bir onaydan sonra temayı kaldırır; onu kullanan sınıflar ve pano varsayılan temaya (**Kâşif**) geçer. En çok 30 tema içe aktarılabilir. Her değişiklik denetim kaydına geçer.

Teknik ayrıntıların hepsi (her renk ve sınır, çerçeveler, sesler, koyu temalar, eksiksiz bir temanın tarifi) depodaki `docs/THEMING.md` dosyasındadır; yapay zekâ araçları da onu okuyabilir ([Yapay zekâ araçları](ai-tools.md)).

## Yapay zekâ araçları

**Yapay zekâ araçları** (yönetim menüsü) öğretmenlerin Claude gibi bir yapay zekâ asistanını Sınıf Pusulası'na bağlamasını sağlar. Varsayılan olarak kapalıdır; öğrenci adları da siz okulun KVKK sorumlusuyla birlikte aksine karar verene kadar okulda kalır. Ayrıntıların hepsi [Yapay zekâ araçları kılavuzu](ai-tools.md)'ndadır. Sayfa bir **Kurulum listesi** ile başlar: yapay zekâ araçlarını açmak, öğrenci verisi ayarının ne anlama geldiği, Claude (`claude.ai`) ve ChatGPT (`chatgpt.com`) dönüş adreslerine tek tıkla izin vermek, Cloudflare Access notu ve ilk araç çağrısının çalışıp çalışmadığı; her satır **Tamam**, **Yapılacak**, **Not** ya da **Siz denetleyin** der. Öğretmenler sonra **Profil ve PIN → Yapay zekâ araçları → Bir yapay zekâ uygulaması bağlayın** adımlarını izler ([Kurulum listesi](ai-tools.md#yöneticiler-için-açma)).

## Asistan bağlantıları

![Denenmiş bir okul bağlantısıyla Asistan bağlantıları](../img/tr/ai-connections.png)

**Yapay zekâ araçları** → **Asistan bağlantıları**, Sınıf Pusulası içindeki asistan için okulun bir yapay zekâ sağlayıcısındaki kendi hesabını bağladığınız yerdir. Siz bir bağlantı eklemeden hiçbir şey bağlanmaz. Bu bölüm **Yapay zekâ araçları** sayfasının ilk bölümüdür; yapay zekâ uygulamalarının (MCP) ayarlarının üstündedir.

Asistan sohbetini açtığınızda öğretmenler bu bağlantıları **Asistan** sayfalarında kullanır (aşağıdaki [Asistan sohbeti](#asistan-sohbeti) bölümüne bakın).

**Bağlantı ekle** şunları sorar:

- **Bağlantı türü**: Anthropic (Claude), OpenAI, Google Gemini, OpenRouter ya da bir **OpenAI uyumlu sunucu** (örneğin Mistral, Groq ya da okulun kendi sunucusunda çalışan Ollama gibi bir model). OpenAI uyumlu sunucu için **Adres (temel URL)** alanına adresini yazarsınız; **Bu adres bu sunucuda ya da okulun ağında** kutusunu yalnızca adres gerçekten yerelse işaretleyin (kutu işaretli değilse yerel adres ya da düz http reddedilir; bulut meta veri adresleri her zaman reddedilir). Adresi ya da bu kutuyu sonradan değiştirmek kayıtlı anahtarı siler; böylece anahtar yeni adrese hiç gönderilmez: anahtarı aynı düzenlemede yeniden yapıştırın.
- **Ad**: öğretmenlerin gördüğü ad.
- **API anahtarı**: bir kez yapıştırılır ve mühürlü saklanır. Yöneticiler de dahil kimse onu bir daha göremez. Değiştirmek için bağlantıyı düzenleyip yenisini yapıştırın. OpenRouter için boş bırakıp kaydettikten sonra **OpenRouter’ı bağla** düğmesini kullanabilirsiniz: OpenRouter'da oturum açar, Sınıf Pusulası'na dönersiniz ve aldığı anahtarı Sınıf Pusulası saklar.
- **Modeller, her satıra bir tane**: sağlayıcının kullandığı model adlarının tam hâli.
- Herkes için **Aylık bütçe (token)** ve **Öğretmen başına günlük mesaj**. Boş bırakmak sınır yok demektir.
- **Veri işleyen onayı** (KVKK): yalnızca okul bu sağlayıcıyı kullanmayı kabul ettiyse işaretleyin. Asistana yazılan mesajlar sağlayıcıya gider; **Öğrenci verisi yapay zekâ araçlarına** kapalıyken sağlayıcı yalnızca takma adları görür.

Bir modelin yanındaki **Modeli dene: …** düğmesi okul verisi içermeyen küçük istekler gönderir: biri bir kelime ister, biri modelden bir deneme aracını kullanmasını ister, üçüncüsü ona rengi rastgele seçilmiş küçük bir kare gösterip rengini tek kelimeyle sorar (rengi doğru söyleyen model listede "resimleri anlayabiliyor" diye görünür; bu deneme hiçbir zaman sonucu başarısız yapmaz). Sonuç metnin ve araçların çalışıp çalışmadığını yazıyla söyler; asistanın ikisine de ihtiyacı vardır. Metin çalışıp araçlı istek başarısız olursa (küçük yerel modellerin çoğu araçları reddeder) sonuç, nedeniyle birlikte "metin çalışıyor ama araçlı istek başarısız oldu" der. Asistan araçlarını her zaman gönderir; bu yüzden düşünme düzeyi ne olursa olsun böyle bir modeli kullanamaz. Bu yalnızca küçük modellerle ilgili değildir: OpenAI'ın kendi kılavuzuna göre (Aralık 2026) GPT-6 Astra ve GPT-6.1 Sol, Sınıf Pusulası'nın kullandığı arayüzde araçları desteklemez. Her model için sonucu deneme gösterir. Yanıt vermeden önce düşünen modellere bunun için yer bırakılır; buna rağmen bir model bir şey yazmadan sınırı doldurursa sonuç bunu söyler. Liste her modeli "araçlarla denendi", "yalnızca metin, araçlar çalışmadı" ya da "denenmedi" olarak, bu ayki kullanımı (mesaj ve token sayısı, yazılanlar asla) ve durumu gösterir.

**Düşünme düzeyi.** Her model için, asistan sohbetinde yanıt vermeden önce ne kadar düşüneceğini seçebilirsiniz. Başlangıçta **Sağlayıcının varsayılanı** seçilidir: kararı sağlayıcı verir. Daha çok düşünmek daha yavaştır, daha pahalıya gelir ve yanıta ayrılan yerin bir kısmını kullanır: OpenRouter üzerinden **En yüksek** ve **Çok yüksek**, bazı modellerde bu yerin yaklaşık %95'ini alabilir. Yanıtlar, yanıt sınırı dolduğu için yarım kalıyorsa daha düşük bir düzey seçin. **Modeli dene: …** düğmesi modelin hangi düzeyleri kabul ettiğini de bulur; denemeden önce seçilecek bir şey yoktur. Yalnızca reddedilmemiş düzeyler sunulur; reddedilenler seçimin altında yazar. "(denenmedi)", denemenin o düzeyi sormadığı anlamına gelir: seçip modeli yeniden deneyerek kontrol edebilirsiniz. Bazı modeller hiçbir düzeyi kabul etmez, bazılarında ise deneme bunu bulamaz; o zaman satırda bu yazar. Model seçilen düzeyi daha sonra bir sohbette reddederse asistan bir kez de düzey belirtmeden sorar, sohbette bunu bir kez söyler ve düzey burada "(reddedildi)" diye görünür. Düzey ancak yeni bir denemede reddedilmezse yeniden sunulur. Sunucu adresi değişince bütün modeller **Sağlayıcının varsayılanı**na döner.

**Okulun varsayılanı** asistanın kullandığı bağlantıyı ve modeli seçer. **Öğretmenler kendi bağlantılarını ekleyebilir** (varsayılan olarak kapalı) açıkken öğretmenler Profil sayfalarında yalnızca kendilerinin kullandığı bir Anthropic, OpenAI, Gemini ya da OpenRouter bağlantısı ekleyebilir; sunucu adresi ekleyemezler. Öğretmenin telefonla giriş yaptığı bir ekranda bağlantı eklemek, değiştirmek ya da denemek için PIN (ya da şifre) yeniden sorulur. Ayarı yeniden kapatmak bu bağlantıların kullanımını, denenmesini ve sağlayıcıyla oturum açmayı durdurur (öğretmen bağlantısını yine silebilir). Öğretmenler okulun varsayılanını Profil sayfalarında yalnızca kullanıma hazırken görür.

**Düzenle** adı, modelleri, sınırları, anahtarı ya da **Bağlantı kullanımda** ayarını değiştirir; **Sil** anahtarı hemen siler (kullanım sayıları kalır). Her değişiklik denetim kaydına geçer, anahtar asla geçmez.

### Tema resimleri

**Tema resimleri** (**Okulun varsayılanı** altında), okulun resim bağlantısını ayarlar. Yöneticiler **Temalar** bölümünde resim yapabilir. Öğretmenler **Temalarım** sayfasında hazır bir temayı her zaman kopyalayıp değiştirebilir. Yeni resim yapabilmeleri için öğretmenlere resim yapma izni verin.

- **Hangi bağlantılar resim yapabilir**: OpenAI, Google Gemini, OpenRouter ya da OpenAI uyumlu bir sunucuya giden, resim yapan bir modeli olan okul bağlantısı (örneğin bir OpenAI GPT görsel modeli, bir Gemini görsel modeli ya da Imagen). Anthropic resim yapmaz. Listede böyle bir bağlantının her modelinin yanında **Resim üretimini dene: …** düğmesi vardır: önce beyaz üzerine düz kırmızı bir daire, sonra bu ilk resimden aynı dairenin mavisini ister ve modelin resim yapıp yapamadığını, örnek bir resimden çalışıp çalışamadığını söyler. İki deneme resmi de aşağıdaki sınırlardan düşer. Liste her modeli "resim yapabiliyor", "resim yapabiliyor, örnek resimden de", "resim denemesi başarısız" ya da "resim denenmedi" olarak gösterir.
- **Resim bağlantısı ve model**: tema resimlerinin yapıldığı tek bağlantı. Asistanın varsayılanından ayrıdır; böylece asistan resim yapmayan bir sağlayıcıyı kullanabilir. Resimler hiçbir zaman bir öğretmenin kendi bağlantısıyla yapılmaz. Bağlantıyı silmek ya da modeli listesinden çıkarmak seçimi temizler.
- Bir resim bağlantısı seçilip hazır olana (açık, anahtarlı, token bütçesi içinde) ve modeli **resim denemesinden** geçene kadar bir not neyin eksik olduğunu söyler. Sonra sayfada **Hazır: yöneticiler … ile tema resimleri yapabilir** yazar. Bundan sonra yöneticiler her zaman tema resmi yapabilir.
- **Öğretmenler tema resimleri yapabilir** (varsayılan olarak kapalı): öğretmenlerin kendi temaları için resim yapabilmelerini sağlar. Aşağıdaki sınırlara ek olarak her öğretmen okulun yerel saatine göre ayda en fazla 60 resim yapabilir. Ayarı kapattığınızda öğretmenlerin sırada bekleyen resimleri durur. Yapay zekâ uygulamaları için olan **Yapay zekâ araçları açık** ayarı, **Temalar** bölümünde resim yapmayı etkilemez.
- **Aylık resim sayısı** (150; resim bağlantısında, herkes birlikte), **Kişi başına günlük resim sayısı** (20) ve **Tema başına resim sayısı** (60, yeniden denemeler dahil), ardından **Resim sınırlarını kaydet**. Her sınır bir tam sayıdır (aylık resim sayısı en fazla 10.000, diğerleri en fazla 1.000). Bir resim istenmeden önce sayılır. Sağlayıcı isteği baştan reddettiyse resim geri verilir; sağlayıcı resim üzerinde çalışmaya başladıktan sonra durduysa (zaman aşımı ya da bazı güvenlik engelleri) para tutmuş olabileceği için sayılmış kalır. Bir sınır resim denemesini durdurursa sonuç hangi sınır olduğunu söyler ve başka istek gönderilmez. Sayfa bu ay resim bağlantısında yapılan resimleri, her bağlantının kullanımı da kendi resimlerini gösterir.

### ChatGPT ile giriş

Bir ChatGPT hesabı henüz bağlanamaz: önce OpenAI'ın Sınıf Pusulası'nı "Sign in with ChatGPT" için onaylaması gerekir. O zamana kadar bu seçenek **Henüz kullanılamıyor** olarak görünür. Başvurmak için okul (ya da sunucuyu işleten kişi) OpenAI geliştirici platformu (platform.openai.com, yardım ve iletişim sayfaları) üzerinden, öğretmenlerin ChatGPT hesaplarını kullanmasını sağlayan bir okul uygulamasını anlatarak erişim ister. OpenAI bir istemci kimliği ve oturum açma adreslerini verince sunucuyu işleten kişi sunucu ayarlarında `AI_CHATGPT_SIGNIN=true` ve öteki `AI_CHATGPT_*` değerlerini girip sunucuyu yeniden başlatır; bundan sonra **ChatGPT ile giriş** öteki türler gibi eklenebilir. O zamana kadar bir OpenAI API anahtarı **OpenAI** türüyle çalışır.

## Asistan sohbeti

**Yapay zekâ araçları** → **Asistan sohbeti** (**Asistan bağlantıları**nın altında), öğretmenlerin **Asistan** sayfalarında bir yapay zekâ modeliyle sohbet etmesini sağlar. Başlangıçta kapalıdır.

- **Öğretmenler asistan sohbetini kullanabilir** ancak hazır bir okul bağlantısı varsa (açık, anahtarla denenmiş, bütçesi içinde) açılabilir. Sohbet için sayfanın aşağısındaki **Yapay zekâ araçları açık** anahtarının da açık olması gerekir: asistan aynı araçları kullanır ve yapay zekâ araçlarının göndereceği bilgileri gönderir ([okuldan ne çıkar](ai-tools.md#asistan-sohbeti)). Anahtarlardan biri kapalıysa öğretmenler nedenini kendi sayfalarında görür.
- Asistan bilgilere her öğretmenin kendi yetkileriyle bakar ve bir şeyi ancak öğretmen kartındaki **Evet**’e bastığında değiştirir. Değişiklikler denetim kaydında öğretmenin adıyla, "yapay zekâ aracı üzerinden" diye yer alır.
- **Bir sohbeti son mesajından sonra sil**: başlangıçta bir öğretim yılı (365 gün); 30 gün ile iki yıl arasında seçilebilir. Eski sohbetler her saat silinir.
- **Asistanı siz de kullanabilirsiniz**: sohbet açıkken yönetim menüsündeki **Asistan** sayfasında okul ayarları, sınıflar, raporlar ve modüllerin kullanımı hakkında sorun ya da bir tema tasarlayın. Asistan yönetici yetkilerinizle okur; değişiklikler (okul ayarları, modüllerin kullanımı, tema taslağı kaydetme) bir kartta sizin **Evet**'inizi bekler. Yanıtlar biçimlendirilmiş gelir, en fazla 200 KB'lık bir .json, .txt ya da .md dosyası eklenebilir ve bir yanıttaki tema paketi dosya olarak indirilebilir. Bir temayı açmak, **Temalar** sayfasında sizin atacağınız bir adım olarak kalır.
- Yalnızca kaç sohbet olduğunu ve kaç hesabın sohbeti olduğunu görürsünüz. Sohbetler özeldir: onları okuyamazsınız ve okulun tam dışa aktarımında yer almazlar (yedeklerde vardır). Her öğretmen kendi sohbetlerini indirebilir. Bir öğrenciyi silmek, adını kayıtlı sohbetlerden de kaldırır. Devre dışı bırakılan bir öğretmenin sohbetleri, devre dışı bırakıldıktan 30 gün sonra silinir (hesap bu süre dolmadan yeniden etkinleştirilirse sohbetler kalır).

![Yönetim → Asistan: başlık, numaralı liste ve tablo ile biçimlendirilmiş bir yanıt](../img/tr/admin-assistant.png)

## Hava durumu

**Okul ayarları** → **Sınıf ekranında hava durumu**: **Hava durumunu göster**, bir **Yer adı** (sizin için) ile **Enlem** ve **Boylam**. Ücretsiz Open-Meteo hizmetine yalnızca bu koordinatlar gönderilir (anahtar yok, okul ya da öğrenci verisi yok). Sunucunun api.open-meteo.com adresine internet erişimi olmalıdır; yoksa hava durumu yalnızca görünmez.

## Öğrenci aktar

**Öğrenci aktar**, öğretmenler başlamadan önce eğitim yılının sınıflarını doldurmak içindir. **Eğitim yılının sınıfları** tablosu açık eğitim yıllarındaki her sınıfı öğrenci sayısıyla gösterir; öğrencisi olmayan sınıfta **Boş** yazar, tablonun üstündeki satır da kaç sınıfın hâlâ boş olduğunu söyler.

1. Bir sınıfın yanındaki **… sınıfına aktar** düğmesine basın (ya da sınıfı **Aktarılacak sınıf** listesinden seçin).
2. e-Okul dosyasını seçin (Excel, CSV, Word, PDF ya da yazılı listenin fotoğrafı) ve **Dosyayı oku** deyin ya da listeyi yapıştırıp **Önizle** deyin. Her şey bu sunucuda okunur; fotoğraflardaki yazı tanıma da sunucuda yapılır.
3. Önizlemeyi öğretmenlerin yaptığı gibi kontrol edin (Öğretmen kılavuzu, "Öğrenci listesi aktarma"): sütunlar, işaretli satırlar ve zaten kayıtlı olabilecek öğrenciler. Sonra onaylayın.
4. Sınıfın öğrenci sayısı artar. Sıradaki sınıfa geçin.

**Birden fazla sınıflı liste** (örneğin bütün okulun sınıf sütunu olan tek bir e-Okul çıktısı): okutmadan önce **Bu listede birden fazla sınıf var** seçeneğini açın. **Bu listedeki sınıflar** dosyadaki bütün sınıfları tek önizlemede gösterir: listede nasıl yazıldığı (3/A, 3-A, 3 A ve "3. Sınıf / A Şubesi" aynı sınıf sayılır), kaç satır olduğu ve hangi sınıf olarak tanındığı. Okulda olmayan bir sınıf **Bu adda sınıf yok** diye işaretlenir: **Aktarılacağı sınıf** altında ona bir sınıf seçin ya da **Bu satırları atla** olarak bırakın. Açık iki öğretim yılında aynı adlı sınıf varsa satır **Bu adda birden fazla sınıf var: birini seçin** diye işaretlenir ve **Aktarılacağı sınıf** önce bu sınıfları öğretim yıllarıyla birlikte gösterir. Dosyada iki sınıfın altında yer alan bir öğrenci **başka bir sınıfta da listelenmiş** diye işaretlenir: sınıf önizlemesinde ilk kayıt için sizin seçiminiz gerekir, sonraki kayıtlar atlanır. Bir liste en fazla 5000 satır olabilir (her sınıf en fazla 2000); daha uzun bir liste kabul edilmez, bu durumda listeyi daha küçük dosyalar hâlinde kaydedin (örneğin her sınıf düzeyi için bir dosya). **N sınıfın önizlemesini hazırla**'ya basın; ardından **Her sınıfı kontrol edin** her sınıf için bir önizleme listeler. Her sınıfı yukarıdaki gibi kontrol edip onaylayın; her birinin kendi raporu, geçmişte kendi satırı ve kendi **Aktarmayı geri al** düğmesi vardır. Seçenek kapalıyken dosya eskisi gibi tek bir sınıfa okunur, başka sınıfların satırları **Başka bir sınıfta listelenmiş** diye işaretlenip atlanır.

**Web sayfası olan .xls dosyaları**: bazı okul sistemleri listeyi .xls adıyla bir web sayfası olarak kaydeder. Böyle bir dosya çalışma kitabı gibi okunur (yalnızca tablosundaki yazılar; sayfadaki hiçbir şey açılmaz ya da çalıştırılmaz) ve önizleme bunu belirtir. Gerçek çalışma kitabı olmayan diğer dosyalar yine kabul edilmez.

Aşağıdaki geçmiş, **Okuldaki tüm aktarmalar** listesini kimin yaptığıyla birlikte gösterir. **Aktarmayı geri al**, öğretmenlerde olduğu gibi aktarmanın eklediklerini kaldırır. Öğretmenler yöneticinin yaptığı aktarmaları görmez ve geri alamaz; öğrencileri sınıflarında hazır bulur. Her aktarma ve geri alma, adınızla denetim kaydına yazılır.

## Öğrenciler

![Öğrenciler](../img/tr/admin-students.png)

**Öğrenciler** okulun bütün öğrencilerini listeler: **Ada ya da numaraya göre ara**, sınıfa göre süz, **Devre dışı öğrencileri de göster**.

- **Öğrenci ekle**.
- **Öğrencileri taşı**: öğrencileri işaretleyip **Seçilenleri taşı**'ya basın, sınıfı ve isteğe bağlı bir **Taşıma tarihi** seçin (boş = bugün; ileri bir tarih öğrencileri o güne kadar kendi sınıflarında tutar). Geçmişleri onlarla birlikte taşınır.
- **Geçmiş**: öğrencinin hangi sınıflarda bulunduğu ve neden (eklendi, aktarıldı, taşındı, üst sınıfa geçti).
- **Devre dışı bırak**: öğrenci sınıf listelerinden kalkar; bütün kayıtları korunur ve yeniden etkinleştirilebilir. Kişisel bağlantısı çalışmaz olur.
- **Kalıcı olarak sil**: yalnızca pasif bir öğrenci için. Sınıf Pusulası nelerin silineceğini gösterir (kayıtlar, dosyalar ve fotoğraflar, öğrencinin adının geçtiği geçmiş kayıtları). Bu işlem geri alınamaz ve bugünden önce alınmış yedekler süreleri dolana kadar öğrenciyi içermeye devam eder. Sınıf sayaçları ve yardımcı toplamları ad olmadan doğru kalır, ancak öğrencinin devam, ödev işaretleri ve Süper Konuşmacılar puanları silinir; bu yüzden raporlar ve puan geçmişi onları artık saymaz. Öğretmenlerin başka yerlere yazdığı ve öğrencinin adını içeren serbest metinler (örneğin bir ders değerlendirmesi) değiştirilmez. Denetim kaydında yalnızca adsız bir "bir öğrenci silindi" notu kalır.
- **Bağlantı**: öğrencinin kişisel bağlantısı (kopyala, yazdır) ile **Acil durum** iptali ya da yenilemesi (bkz. Öğretmen kılavuzu, "Öğrenci bağlantıları"). Devre dışı bir öğrencinin bağlantısı çalışmaz: QR kod ya da adres gösterilmez, **Öğrenciyi yeniden etkinleştir** sunulur ve acil durum işlemi yalnızca iptal eder.

## Raporlar ve denetim kaydı

**Raporlar**: **Okul geneli kullanım** raporu (sınıf, ders ve öğretmen başına sayılar, öğrenci verisi yok) ile bütün sınıf ve ders raporları. Öğretmenlerin kendi ders değerlendirme notları yöneticilere gösterilmez. Her tablonun **CSV** indirmesi vardır ve her indirme kayda geçer.

**Denetim kaydı**: kim neyi ne zaman değiştirdi, sözcüklerle (örneğin "Davet bağlantısı oluşturuldu", kayıt türü "Hesap"). **Kayıt türü** ve **İşlem** listelerinden süzün. Şifreler, PIN'ler ve gizli seçimler burada hiçbir zaman gösterilmez.

## Dışa aktarma

**Bakım** → **Dışa aktarma**:

- **Tüm okul verisini dışa aktar**: her tablo için bir elektronik tablo (CSV), isteğe bağlı olarak yüklenen dosyalar (**Yüklenen dosyaları dahil et**) ve bir içerik listesi bulunan bir ZIP dosyası. Hazırlamak için `EXPORT` yazın. Dosya her öğrencinin verisini **ve öğretmenlerin özel notlarını** içerir: güvenli tutun ve yalnızca okulun veri koruma kurallarının izin verdiği biçimde paylaşın. Hiçbir zaman dahil edilmez: şifreler, PIN'ler, giriş bilgileri, öğrenci bağlantı kodları, eşleştirme kodları ve hiç açıklanmamış Gizli Öğrenciler.
- **Bir öğrencinin verisi (KVKK talebi)**: öğrenciyi seçip **Dışa aktarmayı hazırla**'ya basın. O öğrenci hakkında kaydedilmiş her şey, dosyalarıyla birlikte. Özel öğretmen notları yazarında kalır; dosya kaç tane olduğunu belirtir.

Dışa aktarılan dosya yalnızca **bir kez**, bir saat içinde ve yalnızca sizin tarafınızdan indirilebilir; sonra silinir. Hazırlama ve indirme denetim kaydına geçer.

## Yedekler ve geri yükleme

![Bakım](../img/tr/admin-maintenance.png)

**Bakım** → **Yedekler**: **Son yerel yedek**, **Son uzak yedek**, **Son doğrulama** ve **Son geri yükleme**, disk kullanımı, veri boyutu, uygulama sürümü, veritabanı düzeyi (**Güncel** ya da kaç güncellemenin yeniden başlatma beklediği; **Teknik ayrıntılar** bilgi işlem sorumlusu için iç adı gösterir) ve yerel yedeklerin listesi. Son yedek başarısız olduğunda, yakın tarihli bir uzak kopya olmadığında, veritabanı güncellemeleri yeniden başlatma beklediğinde ya da e-posta bağlantısıyla giren hesaplar giriş yapamadığında burada uyarılar çıkar.

**Şimdi yedekle** ve **Son yedeği doğrula** PIN'inizi sorar ve kayda geçer. PIN'i bir kez **Profil ve PIN** sayfasında belirleyin (önce şu anki şifreniz, sonra 4–8 rakam); PIN yoksa düğme bunu açıklar ve oraya bağlantı verir. Sunucudaki zamanlanmış yedekler bu düğmelere bağlı değildir.

Yedekler sunucuda kendiliğinden alınır (bilgi işlem sorumlusunun ayarladığı gibi saatlik yerel kopyalar ve her gece bir uzak kopya). **Yedekten geri yükleme tarayıcıdan değil, sunucuda yapılır**: önce uygulama durdurulmalıdır. Adım adım işlem, uzak kopyalar ve geri yükleme tatbikatı `docs/OPERATIONS.md` dosyasındadır ("Backups", "Restore").

## Kısaca Bakım sayfası

- **Yedekler**: durum, uyarılar, **Şimdi yedekle**, **Son yedeği doğrula**, yedek listesi.
- **Dışa aktarma**: tüm okul verisi ve tek bir öğrencinin verisi.
- **Yeni öğretim yılı**: yeni yıla geçiş.
- **Sınıf ekranları**: her öğretmenin sınıf panosunun en son açıldığı ekran (aşağıda).

## Sınıf ekranları

**Bakım** → **Sınıf ekranları**, her öğretmen için sınıf panosunun en son açıldığı ekranı gösterir: ne zaman açıldığı, pencere ve ekran boyutu, piksel oranı, tarayıcı ve sistem (örneğin "Chrome 142 · Windows"), ekranın dokunmatik olup olmadığı, panonun tam ekranda olup olmadığı (öğretmenler derslerde tam ekranı kendileri için kapatabilir; bu bilgi kaydedilmeye başlanmadan önce görülen ekranlarda "Kaydedilmedi" yazar), öğretmenin yazı boyutu ve pano ayarları ile son beş farklı boyut (böylece farklı sınıflar görünür). Okul, her sınıfa gitmeden sınıf ekranlarını planlayabilir.

**Ne kaydedilir, neden?** Sınıf panosu her açıldığında (pencere boyutu değişince ya da pano tam ekrana girip çıkınca da en fazla dakikada bir) pano yalnızca bu ekran bilgilerini gönderir. Öğrencilerle ilgili hiçbir şey, tarayıcının tam kimlik metni, adres ya da yazılan bir şey kaydedilmez. Her öğretmen için yalnızca en son değer ve son beş boyut tutulur; bunları yalnızca yöneticiler görür. Tüm okul dışa aktarımında (hesap ayarları arasında) yer alır. Bu özellik ayrı bir modüldür ve ileride kaldırılabilir; verisi de tek bir veritabanı komutuyla silinir (`docs/DECISIONS.md`, D-165).

## Yardım

Üst çubuktaki **Yardım** bu kılavuzları açar. Öğretmenler için [Öğretmen kılavuzu](teacher.md) vardır; [Süper Konuşmacılar kılavuzu](super-speakers.md) okul geneli puan panosunu anlatır.

**Kısa tur.** Yeni bir yönetici hesabına **Yönetim** sayfasında bir kez sorulur: **Burada yeni misiniz? Önemli yerlere bir dakikada göz atın.** **Göster** düğmesi sırayla **Eğitim yılları ve dönemler**, **Sınıf ekle**, **Öğretmen hesabı ekle**, **Ders görevlendirmeleri**, **Öğrenci aktar** ve **Yardım** düğmelerini gösterir; gösterilen düğmeye basıp geri dönebilirsiniz, tur kaldığı yerden sürer. **Turu geç** düğmesi veya Esc tuşu turu bitirir. Yeniden görmek için **Yardım** sayfasını açın ve kılavuz başlığının altındaki **Turu göster** düğmesine basın. Eklediğiniz öğretmenlere öğretmen menüsünde, çocuklara da sayfalarını ilk açışlarında kendi kısa turları önerilir. Turdan önce açılmış hesaplara sorulmaz. Bir çocuğun sayfasını, kartı denemek için bile olsa, önce siz açarsanız çocuğa artık sorulmaz; çocuk turu kendi sayfasındaki **Yardım** bölümünden yine başlatabilir.
