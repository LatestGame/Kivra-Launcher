'use strict';
// Языки интерфейса. Исходные тексты в приложении — русские; здесь словарь «русский → язык»
// и несколько шаблонов для строк с подстановками. Чего нет в словаре — показывается по-русски.
(() => {
  // [русский, English, Қазақша]
  const W = [
    ['Моды', 'Mods', 'Модтар'], ['Ресурспаки', 'Resource packs', 'Ресурс пактері'], ['Шейдеры', 'Shaders', 'Шейдерлер'], ['Модпаки', 'Modpacks', 'Модпактар'],
    [' млн', ' M', ' млн'], [' тыс.', ' K', ' мың'], ['Закрыть', 'Close', 'Жабу'], ['Назад', 'Back', 'Артқа'], ['Вперёд', 'Forward', 'Алға'],
    ['Библиотека', 'Library', 'Кітапхана'], ['Обзор', 'Discover', 'Шолу'], ['Скриншоты', 'Screenshots', 'Скриншоттар'], ['Скины', 'Skins', 'Скиндер'],
    ['Аккаунты', 'Accounts', 'Аккаунттар'], ['Настройки', 'Settings', 'Баптаулар'], ['запущена', 'running', 'іске қосылған'], ['запуск…', 'starting…', 'іске қосылуда…'],
    ['Нет активных сборок', 'No running instances', 'Белсенді жинақтар жоқ'], ['Обзор: моды, модпаки, ресурспаки, шейдеры', 'Discover: mods, modpacks, resource packs, shaders', 'Шолу: модтар, модпактар, ресурс пактері, шейдерлер'],
    ['Скриншоты из всех сборок', 'Screenshots from all instances', 'Барлық жинақтардағы скриншоттар'], ['Новая сборка', 'New instance', 'Жаңа жинақ'], ['Нет аккаунта', 'No account', 'Аккаунт жоқ'],
    ['Войдите в аккаунт Microsoft', 'Sign in to your Microsoft account', 'Microsoft аккаунтына кіріңіз'],
    ['Лаунчер запускает игру только с лицензионным аккаунтом Minecraft: Java Edition. Вход занимает минуту — по коду на странице Microsoft.', 'The launcher runs the game only with a licensed Minecraft: Java Edition account. Signing in takes a minute — enter a code on the Microsoft page.', 'Лаунчер ойынды тек лицензиялы Minecraft: Java Edition аккаунтымен іске қосады. Кіру бір минут алады — Microsoft бетіндегі кодты енгізіңіз.'],
    ['Перейти ко входу', 'Go to sign-in', 'Кіруге өту'], ['Поиск по сборкам', 'Search instances', 'Жинақтардан іздеу'], ['Последний запуск', 'Last played', 'Соңғы іске қосу'],
    ['Название', 'Name', 'Атауы'], ['Дата создания', 'Date created', 'Жасалған күні'], ['Все загрузчики', 'All loaders', 'Барлық жүктегіштер'],
    ['Пока нет ни одной сборки. Создайте первую или установите готовый модпак.', 'No instances yet. Create one or install a ready-made modpack.', 'Әзірге жинақ жоқ. Біріншісін жасаңыз немесе дайын модпак орнатыңыз.'],
    ['Найти модпак', 'Find a modpack', 'Модпак табу'], ['Ничего не найдено.', 'Nothing found.', 'Ештеңе табылмады.'], ['Импорт', 'Import', 'Импорттау'],
    ['Без группы', 'No group', 'Топсыз'], ['Остановить', 'Stop', 'Тоқтату'], ['Играть', 'Play', 'Ойнау'], ['Запущена', 'Running', 'Іске қосылған'], ['Подготовка…', 'Preparing…', 'Дайындалуда…'],
    ['Сначала войдите через аккаунт Microsoft (раздел «Аккаунты»)', 'Sign in with a Microsoft account first (“Accounts” section)', 'Алдымен Microsoft аккаунтымен кіріңіз («Аккаунттар» бөлімі)'],
    ['Например: Выживание', 'For example: Survival', 'Мысалы: Аман қалу'], [' (экспериментально)', ' (experimental)', ' (эксперименттік)'],
    ['Пусто — последняя стабильная', 'Empty — latest stable', 'Бос — соңғы тұрақты'], ['Загрузка списка…', 'Loading list…', 'Тізім жүктелуде…'], ['Создать', 'Create', 'Жасау'],
    ['Не удалось загрузить: ', 'Failed to load: ', 'Жүктеу сәтсіз: '], ['Загрузчик модов', 'Mod loader', 'Мод жүктегіші'], ['Версия загрузчика', 'Loader version', 'Жүктегіш нұсқасы'],
    ['Версия Minecraft', 'Minecraft version', 'Minecraft нұсқасы'], ['показывать снапшоты', 'show snapshots', 'снапшоттарды көрсету'], ['Память, МБ', 'Memory, MB', 'Жад, МБ'], ['Отмена', 'Cancel', 'Бас тарту'],
    ['Отпустите файлы для импорта (.mrpack, .zip или скин .png)', 'Drop files to import (.mrpack, .zip or a .png skin)', 'Импорттау үшін файлдарды жіберіңіз (.mrpack, .zip немесе .png скин)'],
    ['Нужны PNG-файлы скинов', 'PNG skin files are required', 'Скиндердің PNG файлдары қажет'], ['Нужны файлы .mrpack или .zip', '.mrpack or .zip files are required', '.mrpack немесе .zip файлдары қажет'],
    ['Скачайте вручную', 'Download manually', 'Қолмен жүктеңіз'],
    ['Автор модпака запретил скачивание сторонними программами. Скачайте файл на сайте, затем импортируйте его кнопкой «Импорт».', 'The modpack author disabled downloads by third-party apps. Download the file on the website, then import it with the “Import” button.', 'Модпак авторы үшінші тарап бағдарламаларымен жүктеуге тыйым салған. Файлды сайттан жүктеп, «Импорттау» түймесімен импорттаңыз.'],
    ['Открыть страницу', 'Open page', 'Бетті ашу'], ['Сборка создана', 'Instance created', 'Жинақ жасалды'],
    ['Скачайте их на сайте и добавьте кнопкой «Добавить файлы» на странице сборки:', 'Download them on the website and add them with the “Add files” button on the instance page:', 'Оларды сайттан жүктеп, жинақ бетіндегі «Файлдар қосу» түймесімен қосыңыз:'],
    ['Сайт', 'Website', 'Сайт'], ['Открыть сборку', 'Open instance', 'Жинақты ашу'], ['Ещё не запускалась', 'Never played', 'Әлі іске қосылмаған'], ['Папка', 'Folder', 'Қалта'], ['Удалить', 'Delete', 'Жою'],
    ['Содержимое', 'Content', 'Мазмұны'], ['Журнал', 'Log', 'Журнал'],
    ['В сборке Vanilla моды не работают. Создайте сборку с Fabric, Quilt, Forge или NeoForge — или переключитесь на ресурспаки.', 'Mods do not work in a Vanilla instance. Create an instance with Fabric, Quilt, Forge or NeoForge — or switch to resource packs.', 'Vanilla жинағында модтар жұмыс істемейді. Fabric, Quilt, Forge немесе NeoForge жинағын жасаңыз — немесе ресурс пактеріне ауысыңыз.'],
    ['Фильтр по названию', 'Filter by name', 'Атауы бойынша сүзу'], ['Сортировка', 'Sort', 'Сұрыптау'], ['По названию', 'By name', 'Атауы бойынша'], ['Сначала новые', 'Newest first', 'Алдымен жаңалары'],
    ['Сначала старые', 'Oldest first', 'Алдымен ескілері'], ['По размеру', 'By size', 'Өлшемі бойынша'], ['Проверить обновления', 'Check for updates', 'Жаңартуларды тексеру'], ['Добавить файлы', 'Add files', 'Файлдар қосу'],
    ['Найти ещё', 'Find more', 'Тағы табу'], ['добавлен вручную', 'added manually', 'қолмен қосылған'], ['зависимость', 'dependency', 'тәуелділік'], ['Выключить', 'Disable', 'Өшіру'], ['Включить', 'Enable', 'Қосу'],
    ['Ничего не добавлено', 'Nothing added', 'Ештеңе қосылмады'], ['Проверяю обновления…', 'Checking for updates…', 'Жаңартулар тексерілуде…'], ['Обновить всё', 'Update all', 'Барлығын жаңарту'],
    ['новая версия', 'new version', 'жаңа нұсқа'], ['Обновить', 'Update', 'Жаңарту'], ['Здесь появится вывод игры после запуска.', 'Game output will appear here after launch.', 'Ойын шығысы іске қосқаннан кейін осында көрінеді.'],
    ['Сохранено', 'Saved', 'Сақталды'], ['Группа (необязательно)', 'Group (optional)', 'Топ (міндетті емес)'],
    ['Сборки с одинаковой группой показываются в библиотеке вместе. Пусто — без группы.', 'Instances with the same group are shown together in the library. Empty — no group.', 'Бірдей топтағы жинақтар кітапханада бірге көрсетіледі. Бос — топсыз.'],
    ['Игра и загрузчик', 'Game and loader', 'Ойын және жүктегіш'], ['Сохранить', 'Save', 'Сақтау'], ['Сколько результатов показывать', 'How many results to show', 'Қанша нәтиже көрсету'],
    ['Популярные', 'Popular', 'Танымал'], ['Недавно обновлённые', 'Recently updated', 'Жақында жаңартылған'], ['Новые', 'Newest', 'Жаңалары'], ['Категория', 'Category', 'Санат'], ['Все категории', 'All categories', 'Барлық санаттар'],
    ['Моды, модпаки, ресурспаки и шейдеры — без рекламы.', 'Mods, modpacks, resource packs and shaders — no ads.', 'Модтар, модпактар, ресурс пактері және шейдерлер — жарнамасыз.'],
    ['Найти', 'Search', 'Іздеу'], ['Показать:', 'Show:', 'Көрсету:'], ['Для сборки:', 'For instance:', 'Жинақ үшін:'], ['нет сборок', 'no instances', 'жинақ жоқ'],
    ['Приключения', 'Adventure', 'Шытырман оқиға'], ['Проклятое', 'Cursed', 'Қарғыс атқан'], ['Декор', 'Decoration', 'Безендіру'], ['Экономика', 'Economy', 'Экономика'], ['Снаряжение', 'Equipment', 'Жабдық'], ['Еда', 'Food', 'Тағам'],
    ['Механики игры', 'Game mechanics', 'Ойын механикасы'], ['Библиотеки', 'Libraries', 'Кітапханалар'], ['Магия', 'Magic', 'Сиқыр'], ['Управление', 'Management', 'Басқару'], ['Мини-игры / аркады', 'Minigames / arcade', 'Мини-ойындар / аркада'],
    ['Мобы', 'Mobs', 'Мобтар'], ['Оптимизация', 'Optimization', 'Оңтайландыру'], ['Социальное', 'Social', 'Әлеуметтік'], ['Хранение', 'Storage', 'Сақтау'], ['Технологии', 'Technology', 'Технологиялар'], ['Транспорт', 'Transportation', 'Көлік'],
    ['Утилиты', 'Utility', 'Утилиталар'], ['Генерация мира', 'World generation', 'Әлем генерациясы'], ['Бой', 'Combat', 'Ұрыс'], ['Мультяшный', 'Cartoon', 'Мультфильм стилі'], ['Фэнтези', 'Fantasy', 'Фэнтези'], ['Реалистичный', 'Realistic', 'Шынайы'],
    ['Полуреалистичный', 'Semi-realistic', 'Жартылай шынайы'], ['Простой', 'Simplistic', 'Қарапайым'], ['Тематический', 'Themed', 'Тақырыптық'], ['Твики', 'Tweaks', 'Түзетулер'], ['Для модов', 'Modded', 'Модтарға арналған'],
    ['Как в ваниле', 'Vanilla-like', 'Ванильге ұқсас'], ['Звук', 'Audio', 'Дыбыс'], ['Блоки', 'Blocks', 'Блоктар'], ['Существа', 'Entities', 'Тіршілік иелері'], ['Окружение', 'Environment', 'Қоршаған орта'], ['Шрифты', 'Fonts', 'Қаріптер'],
    ['Интерфейс', 'Interface', 'Интерфейс'], ['Предметы', 'Items', 'Заттар'], ['Языки', 'Languages', 'Тілдер'], ['Модели', 'Models', 'Модельдер'], ['Трассировка лучей', 'Path tracing', 'Сәуле трассировкасы'], ['Отражения', 'Reflections', 'Шағылыстар'],
    ['Цветной свет', 'Colored lighting', 'Түрлі-түсті жарық'], ['Растительность', 'Foliage', 'Өсімдіктер'], ['Приключения и RPG', 'Adventure and RPG', 'Шытырман оқиға және RPG'], ['Броня, оружие, инструменты', 'Armor, weapons, tools', 'Сауыт, қару, құралдар'],
    ['Карты и информация', 'Maps and information', 'Карталар және ақпарат'], ['Разное', 'Miscellaneous', 'Әртүрлі'], ['Косметика', 'Cosmetic', 'Косметика'], ['Серверные утилиты', 'Server utility', 'Сервер утилиталары'], ['Дополнения', 'Addons', 'Қосымшалар'],
    ['Еда и готовка', 'Food and cooking', 'Тағам және дайындау'], ['Редстоун', 'Redstone', 'Редстоун'], ['Обучение', 'Education', 'Оқыту'],
    ['Вставьте ключ CurseForge', 'Paste your CurseForge key', 'CurseForge кілтін қойыңыз'], ['Ключ сохранён', 'Key saved', 'Кілт сақталды'], ['CurseForge просит бесплатный ключ', 'CurseForge asks for a free key', 'CurseForge тегін кілт сұрайды'],
    ['Каталог CurseForge не отдаёт моды без ключа — это правило самого CurseForge, обойти его нельзя. Ключ нужен один раз. ', 'The CurseForge catalog does not serve mods without a key — this is CurseForge’s own rule and cannot be bypassed. The key is needed only once. ', 'CurseForge каталогы кілтсіз модтар бермейді — бұл CurseForge ережесі, оны айналып өту мүмкін емес. Кілт бір рет қажет. '],
    ['Большинство популярных модов есть и на Modrinth — он работает без ключа.', 'Most popular mods are also on Modrinth — it works without a key.', 'Көптеген танымал модтар Modrinth-те де бар — ол кілтсіз жұмыс істейді.'],
    ['Получить ключ', 'Get a key', 'Кілт алу'], ['Перейти на Modrinth', 'Switch to Modrinth', 'Modrinth-ке өту'],
    ['Сначала создайте сборку — моды, ресурспаки и шейдеры ставятся в конкретную сборку.', 'Create an instance first — mods, resource packs and shaders are installed into a specific instance.', 'Алдымен жинақ жасаңыз — модтар, ресурс пактері және шейдерлер нақты жинаққа орнатылады.'],
    ['Ищу…', 'Searching…', 'Ізделуде…'], [' загрузок', ' downloads', ' жүктеу'], ['Автор ограничил загрузку сторонними программами — установка по ссылке на сайте.', 'The author restricted downloads by third-party apps — install via the website link.', 'Автор үшінші тарап бағдарламаларымен жүктеуді шектеген — сайттағы сілтеме арқылы орнатыңыз.'],
    ['Версии', 'Versions', 'Нұсқалар'], ['Ставлю…', 'Installing…', 'Орнатылуда…'], ['Установить', 'Install', 'Орнату'], [' (зависимость)', ' (dependency)', ' (тәуелділік)'], ['ошибка', 'error', 'қате'],
    ['Загрузка…', 'Loading…', 'Жүктелуде…'], ['Подходящих версий нет', 'No matching versions', 'Сәйкес нұсқалар жоқ'], ['Запуск игры требует лицензионный аккаунт Microsoft', 'Launching the game requires a licensed Microsoft account', 'Ойынды іске қосу үшін лицензиялы Microsoft аккаунты қажет'],
    ['Аккаунтов пока нет.', 'No accounts yet.', 'Әзірге аккаунт жоқ.'], ['выбран', 'selected', 'таңдалған'], ['Выбрать', 'Select', 'Таңдау'], ['Добавить аккаунт', 'Add account', 'Аккаунт қосу'], ['Войти через Microsoft', 'Sign in with Microsoft', 'Microsoft арқылы кіру'],
    ['Получаю код…', 'Getting code…', 'Код алынуда…'], ['Вход через Microsoft', 'Microsoft sign-in', 'Microsoft арқылы кіру'], ['Откройте страницу Microsoft, введите этот код и подтвердите вход:', 'Open the Microsoft page, enter this code and confirm sign-in:', 'Microsoft бетін ашып, осы кодты енгізіңіз және кіруді растаңыз:'],
    ['Открыть страницу Microsoft', 'Open Microsoft page', 'Microsoft бетін ашу'], ['Вход выполнен', 'Signed in', 'Кіру орындалды'], ['Сегодня', 'Today', 'Бүгін'], ['Вчера', 'Yesterday', 'Кеше'], ['Сборка', 'Instance', 'Жинақ'],
    ['Все сборки и версии', 'All instances and versions', 'Барлық жинақтар мен нұсқалар'], ['Все скриншоты из ваших сборок. В игре они делаются клавишей F2.', 'All screenshots from your instances. In game, press F2 to take one.', 'Жинақтарыңыздағы барлық скриншоттар. Ойында F2 пернесімен жасалады.'],
    ['Открыть папку', 'Open folder', 'Қалтаны ашу'], ['Загружаю…', 'Loading…', 'Жүктелуде…'], ['В этой сборке скриншотов нет.', 'No screenshots in this instance.', 'Бұл жинақта скриншоттар жоқ.'],
    ['Пока нет ни одного скриншота. Нажмите F2 в игре — снимок появится здесь.', 'No screenshots yet. Press F2 in game — the shot will appear here.', 'Әзірге скриншот жоқ. Ойында F2 басыңыз — сурет осында пайда болады.'],
    ['Скопировано в буфер обмена', 'Copied to clipboard', 'Буферге көшірілді'], ['Переместить скриншот в корзину?', 'Move the screenshot to the Recycle Bin?', 'Скриншотты себетке жылжыту керек пе?'], ['В корзину', 'To Recycle Bin', 'Себетке'],
    ['Копировать', 'Copy', 'Көшіру'], ['Открыть', 'Open', 'Ашу'], ['Показать в папке', 'Show in folder', 'Қалтада көрсету'], ['Дальше', 'Next', 'Келесі'],
    ['Храните скины здесь и меняйте их в один клик. Файл — PNG 64×64 (или 64×32); можно перетащить в окно.', 'Keep skins here and switch them in one click. File: PNG 64×64 (or 64×32); you can drag it into the window.', 'Скиндерді осында сақтап, бір басумен ауыстырыңыз. Файл — PNG 64×64 (немесе 64×32); терезеге сүйреп апаруға болады.'],
    ['Добавить скин (PNG)', 'Add skin (PNG)', 'Скин қосу (PNG)'], ['Аккаунт', 'Account', 'Аккаунт'], ['Чтобы менять скин, войдите в аккаунт Microsoft. Библиотеку скинов можно собирать и без входа.', 'Sign in to a Microsoft account to change your skin. You can build the skin library without signing in.', 'Скинді ауыстыру үшін Microsoft аккаунтына кіріңіз. Скиндер кітапханасын кірместен де жинауға болады.'],
    ['К аккаунтам', 'To accounts', 'Аккаунттарға'], ['Тонкие руки', 'Slim arms', 'Жіңішке қолдар'], ['Классический', 'Classic', 'Классикалық'], ['Сохранено в библиотеку', 'Saved to library', 'Кітапханаға сақталды'],
    ['Сохранить в библиотеку', 'Save to library', 'Кітапханаға сақтау'], ['В библиотеке пока нет скинов. Добавьте PNG-файл или перетащите его в окно.', 'No skins in the library yet. Add a PNG file or drag it into the window.', 'Кітапханада әзірге скиндер жоқ. PNG файлын қосыңыз немесе терезеге сүйреп апарыңыз.'],
    ['Классич.', 'Classic', 'Классик.'], ['Тонкие', 'Slim', 'Жіңішке'], ['Войдите в аккаунт', 'Sign in to an account', 'Аккаунтқа кіріңіз'], ['Скин изменён', 'Skin changed', 'Скин өзгертілді'], ['Применить', 'Apply', 'Қолдану'],
    ['Пусто = Java скачается автоматически', 'Empty = Java is downloaded automatically', 'Бос = Java автоматты түрде жүктеледі'], ['Настройки сохранены', 'Settings saved', 'Баптаулар сақталды'],
    ['Лаунчер не показывает рекламу и не отправляет телеметрию. Сеть используется только для Mojang, Modrinth, CurseForge, загрузчиков модов и входа Microsoft.', 'The launcher shows no ads and sends no telemetry. The network is used only for Mojang, Modrinth, CurseForge, mod loaders and Microsoft sign-in.', 'Лаунчер жарнама көрсетпейді және телеметрия жібермейді. Желі тек Mojang, Modrinth, CurseForge, мод жүктегіштері және Microsoft кіруі үшін қолданылады.'],
    ['Оформление', 'Appearance', 'Көрініс'], ['Тема:', 'Theme:', 'Тақырып:'], ['Тёмная', 'Dark', 'Қараңғы'], ['Светлая', 'Light', 'Жарық'], ['Игра', 'Game', 'Ойын'], ['Путь к Java (необязательно)', 'Java path (optional)', 'Java жолы (міндетті емес)'],
    ['Память по умолчанию для новых сборок, МБ', 'Default memory for new instances, MB', 'Жаңа жинақтарға әдепкі жад, МБ'], ['Ошибка', 'Error', 'Қате'], ['Язык:', 'Language:', 'Тіл:'], ['МБ', 'MB', 'МБ'],
    ['Минуту…', 'One moment…', 'Бір минут…'],
  ];

  // Шаблоны строк с подстановками {1}, {2}: [русский, English, Қазақша]
  const T = [
    ['{1} — запущена', '{1} — running', '{1} — іске қосылған'],
    ['{1} — запуск…', '{1} — starting…', '{1} — іске қосылуда…'],
    ['Активных сборок: {1}', 'Running instances: {1}', 'Белсенді жинақтар: {1}'],
    ['Импортировано сборок: {1} из {2}', 'Imported instances: {1} of {2}', 'Импортталған жинақтар: {1} / {2}'],
    ['Не скачано файлов: {1}', 'Files not downloaded: {1}', 'Жүктелмеген файлдар: {1}'],
    ['Удалить сборку «{1}» вместе с модами и мирами? Это нельзя отменить.', 'Delete instance “{1}” with its mods and worlds? This cannot be undone.', '«{1}» жинағын модтары мен әлемдерімен бірге жою керек пе? Мұны қайтару мүмкін емес.'],
    ['Здесь пока пусто. Нажмите «Найти ещё» — раздел «{1}» — или «Добавить файлы», если файл скачан вручную.', 'Nothing here yet. Click “Find more” — the “{1}” section — or “Add files” if you downloaded the file manually.', 'Мұнда әзірге бос. «Тағы табу» түймесін басыңыз — «{1}» бөлімі — немесе файл қолмен жүктелсе, «Файлдар қосу».'],
    ['Удалить «{1}»?', 'Delete “{1}”?', '«{1}» жою керек пе?'],
    ['✓ Добавлено: {1}', '✓ Added: {1}', '✓ Қосылды: {1}'],
    ['Всё актуально (проверено: {1}). Файлы, добавленные вручную, не проверяются.', 'Everything is up to date (checked: {1}). Manually added files are not checked.', 'Барлығы өзекті (тексерілді: {1}). Қолмен қосылған файлдар тексерілмейді.'],
    ['Всё актуально (проверено: {1}, не удалось проверить: {2}). Файлы, добавленные вручную, не проверяются.', 'Everything is up to date (checked: {1}, could not check: {2}). Manually added files are not checked.', 'Барлығы өзекті (тексерілді: {1}, тексеру сәтсіз: {2}). Қолмен қосылған файлдар тексерілмейді.'],
    ['Доступны обновления: {1}', 'Updates available: {1}', 'Қолжетімді жаңартулар: {1}'],
    ['{1} → новая версия', '{1} → new version', '{1} → жаңа нұсқа'],
    ['✓ {1} обновлён', '✓ {1} updated', '✓ {1} жаңартылды'],
    ['Обновлено: {1}', 'Updated: {1}', 'Жаңартылды: {1}'],
    ['Поиск: {1}', 'Search: {1}', 'Іздеу: {1}'],
    ['от {1} · ', 'by {1} · ', '{1} · '],
    ['✓ {1}: версия заменена', '✓ {1}: version replaced', '✓ {1}: нұсқа ауыстырылды'],
    ['• {1}: уже установлен', '• {1}: already installed', '• {1}: бұрын орнатылған'],
    ['⚠ {1}: скачайте вручную на сайте и добавьте кнопкой «Добавить файлы»', '⚠ {1}: download it manually on the website and add it with “Add files”', '⚠ {1}: сайттан қолмен жүктеп, «Файлдар қосу» түймесімен қосыңыз'],
    ['⚠ {1}: нет версии под эту сборку', '⚠ {1}: no version for this instance', '⚠ {1}: бұл жинаққа нұсқа жоқ'],
    ['✓ {1} (зависимость)', '✓ {1} (dependency)', '✓ {1} (тәуелділік)'],
    ['Доступные версии для Minecraft {1}', 'Available versions for Minecraft {1}', 'Minecraft {1} үшін қолжетімді нұсқалар'],
    ['Последний запуск: {1}', 'Last played: {1}', 'Соңғы іске қосу: {1}'],
    ['добавлен {1}', 'added {1}', 'қосылған {1}'],
    ['{1} МБ', '{1} MB', '{1} МБ'],
    ['Добавлено скинов: {1}', 'Skins added: {1}', 'Қосылған скиндер: {1}'],
    ['Сейчас на аккаунте {1}', 'Currently on account {1}', 'Қазір аккаунтта {1}'],
    ['Удалить скин «{1}» из библиотеки?', 'Remove skin “{1}” from the library?', '«{1}» скинін кітапханадан жою керек пе?'],
    ['Модпак: {1}', 'Modpack: {1}', 'Модпак: {1}'],
    ['Скачиваю: {1}', 'Downloading: {1}', 'Жүктелуде: {1}'],
    ['Игра завершилась с кодом {1}. Подробности — во вкладке «Журнал».', 'The game exited with code {1}. Details are in the “Log” tab.', 'Ойын {1} кодымен аяқталды. Толығырақ — «Журнал» қойындысында.'],
  ];
  // Главный список ключей: сначала слова (W), затем шаблоны (T). Языковые пакеты — массивы в этом порядке.
  const KEYS = [...W.map((r) => r[0]), ...T.map((r) => r[0])];
  const TOFF = W.length;
  const col = (i) => [...W.map((r) => r[i]), ...T.map((r) => r[i])];

  // Шаблон по регулярному выражению: [regex, индекс в T, функция обработки аргументов]
  const PATTERNS = [
    [/^(.+) — запущена$/, 0], [/^(.+) — запуск…$/, 1], [/^Активных сборок: (\d+)$/, 2],
    [/^Импортировано сборок: (\d+) из (\d+)$/, 3], [/^Не скачано файлов: (\d+)$/, 4],
    [/^Удалить сборку «(.+)» вместе с модами и мирами\? Это нельзя отменить\.$/, 5],
    [/^Здесь пока пусто\. Нажмите «Найти ещё» — раздел «(.+)» — или «Добавить файлы», если файл скачан вручную\.$/, 6, (a) => [tr(a[0])]],
    [/^Удалить «(.+)»\?$/, 7], [/^✓ Добавлено: (\d+)$/, 8],
    [/^Всё актуально \(проверено: (\d+)\)\. Файлы, добавленные вручную, не проверяются\.$/, 9],
    [/^Всё актуально \(проверено: (\d+), не удалось проверить: (\d+)\)\. Файлы, добавленные вручную, не проверяются\.$/, 10],
    [/^Доступны обновления: (\d+)$/, 11], [/^(.+) → новая версия$/, 12], [/^✓ (.+) обновлён$/, 13], [/^Обновлено: (\d+)$/, 14],
    [/^Поиск: (.+)$/, 15], [/^от (.+) · $/, 16], [/^✓ (.+): версия заменена$/, 17], [/^• (.+): уже установлен$/, 18],
    [/^⚠ (.+): скачайте вручную на сайте и добавьте кнопкой «Добавить файлы»$/, 19], [/^⚠ (.+): нет версии под эту сборку$/, 20],
    [/^✓ (.+) \(зависимость\)$/, 21],
    [/^Доступные версии для Minecraft (.+)$/, 22], [/^Последний запуск: (.+)$/, 23], [/^добавлен (.+)$/, 24], [/^(\d+(?:\.\d+)?) МБ$/, 25],
    [/^Добавлено скинов: (\d+)$/, 26], [/^Сейчас на аккаунте (.+)$/, 27],
    [/^Удалить скин «(.+)» из библиотеки\?$/, 28], [/^Модпак: (.*)$/, 29], [/^Скачиваю: (.+)$/, 30],
    [/^Игра завершилась с кодом (.+)\. Подробности — во вкладке «Журнал»\.$/, 31],
  ];

  // Встроенные языки и подгружаемые пакеты (файлы lang/<код>.js)
  const BUILTIN = { ru: 'Русский', en: 'English', kk: 'Қазақша' };
  const PACKS = [
    ['uk', 'Українська', 'uk-UA'], ['be', 'Беларуская', 'be-BY'], ['uz', 'Oʻzbekcha', 'uz-UZ'], ['ky', 'Кыргызча', 'ky-KG'], ['az', 'Azərbaycanca', 'az-AZ'],
    ['tr', 'Türkçe', 'tr-TR'], ['de', 'Deutsch', 'de-DE'], ['fr', 'Français', 'fr-FR'], ['es', 'Español', 'es-ES'], ['pt', 'Português', 'pt-BR'],
    ['it', 'Italiano', 'it-IT'], ['pl', 'Polski', 'pl-PL'], ['cs', 'Čeština', 'cs-CZ'], ['nl', 'Nederlands', 'nl-NL'], ['id', 'Bahasa Indonesia', 'id-ID'],
    ['vi', 'Tiếng Việt', 'vi-VN'], ['zh', '简体中文', 'zh-CN'], ['ja', '日本語', 'ja-JP'], ['ko', '한국어', 'ko-KR'],
  ];
  const LANGS = { ...BUILTIN };
  const LOCALES = { ru: 'ru-RU', en: 'en-GB', kk: 'kk-KZ' };
  for (const [c, n, l] of PACKS) { LANGS[c] = n; LOCALES[c] = l; }
  const dicts = { en: col(1), kk: col(2) };
  let lang = 'ru';

  const fill = (tpl, args) => tpl.replace(/\{(\d)\}/g, (_m, i) => (args[i - 1] != null ? args[i - 1] : ''));

  // Дополнительный словарь: объект «русский текст → перевод» (lang/<код>.js вызывает dict()).
  // Ключ с {1}, {2}… — шаблон: подставленные части тоже переводятся.
  const extra = {}; // код -> { exact: Map, pats: [[regex, перевод]] }
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function dict(code, obj) {
    if (!LANGS[code] || !obj || typeof obj !== 'object') return;
    const d = extra[code] || (extra[code] = { exact: new Map(), pats: [] });
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v !== 'string' || !v) continue;
      if (/\{\d\}/.test(k)) {
        const order = [];
        const src = '^' + k.split(/(\{\d\})/).map((part) => {
          const m = /^\{(\d)\}$/.exec(part);
          if (!m) return esc(part);
          order.push(Number(m[1]));
          return '([\\s\\S]*?)';
        }).join('') + '$';
        d.pats.push([new RegExp(src), v, order]);
      } else d.exact.set(k, v);
    }
    // длинные шаблоны проверяем первыми — они точнее
    d.pats.sort((a, b) => b[0].source.length - a[0].source.length);
  }
  function trExtra(s, depth) {
    const d = extra[lang];
    if (!d) return null;
    const v = d.exact.get(s);
    if (v) return v;
    if (depth > 2) return null;
    for (const [re, tpl, order] of d.pats) {
      const m = re.exec(s);
      if (!m) continue;
      const args = [];
      order.forEach((n, i) => { args[n - 1] = m[i + 1]; });
      return fill(tpl, args.map((a) => (a ? trDeep(a, depth + 1) : a)));
    }
    return null;
  }
  function trDeep(s, depth) {
    const t = tr(s, depth);
    return t;
  }

  function tr(s, depth = 0) {
    if (lang === 'ru' || typeof s !== 'string' || !s) return s;
    const arr = dicts[lang];
    if (!arr) return trExtra(s, depth) || s;
    const idx = KEYSET.get(s);
    if (idx !== undefined && idx < TOFF) return arr[idx] || s;
    const ex = extra[lang] && extra[lang].exact.get(s);
    if (ex) return ex;
    for (const [re, ti, fix] of PATTERNS) {
      const m = re.exec(s);
      if (!m) continue;
      const tpl = arr[TOFF + ti];
      if (!tpl) return s;
      let args = m.slice(1);
      if (fix) args = fix(args);
      return fill(tpl, args);
    }
    const x = trExtra(s, depth);
    if (x) return x;
    const m = /^(.+) · Minecraft (.+) · (.+) · (\d+(?:\.\d+)?) МБ$/.exec(s);
    if (m) return `${m[1]} · Minecraft ${m[2]} · ${m[3]} · ${tr(m[4] + ' МБ')}`;
    const e = /^✗ (.+?): (.+)$/.exec(s);
    if (e) return `✗ ${e[1]}: ${tr(e[2])}`;
    if (/^✓ .+$/.test(s)) return s;
    return s;
  }
  const KEYSET = new Map(KEYS.map((k, i) => [k, i]));

  // Файл языка вызывает add(код, массив строк в порядке KEYS)
  function add(code, strings) {
    if (LANGS[code] && Array.isArray(strings)) dicts[code] = strings;
  }
  const loading = {};
  /** Подгружает языковой пакет (если он ещё не загружен); возвращает промис. */
  function load(code) {
    if (code === 'ru' || extra[code] || !LANGS[code]) return Promise.resolve();
    if (loading[code]) return loading[code];
    loading[code] = new Promise((resolve) => {
      if (typeof document === 'undefined' || !document.createElement) return resolve();
      const el = document.createElement('script');
      el.src = `lang/${code}.js`;
      const t = setTimeout(resolve, 4000); // файл не ответил — не держим интерфейс
      el.onload = () => { clearTimeout(t); resolve(); };
      el.onerror = () => { clearTimeout(t); loading[code] = null; resolve(); }; // нет файла — остаётся русский
      (document.head || document.body).append(el);
    });
    return loading[code];
  }

  window.I18N = {
    LANGS,
    tr,
    add,
    dict,
    load,
    KEYS,
    get lang() { return lang; },
    set(l) { lang = LANGS[l] && (l === 'ru' || dicts[l] || extra[l]) ? l : 'ru'; if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = lang; },
    locale: () => LOCALES[lang],
  };
})();
