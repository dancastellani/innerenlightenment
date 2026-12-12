import { useEffect, useState, type ReactNode } from 'react';
import { AppState, BackHandler, Image, Linking, Modal, Pressable, ScrollView, Share, StatusBar, StyleSheet, Switch, Text, useColorScheme, View } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { useFonts, Literata_400Regular, Literata_400Regular_Italic, Literata_600SemiBold } from '@expo-google-fonts/literata';
import portugueseContent from '../content/pt/messages.json';
import englishContent from '../content/en/messages.json';
import portugueseLabels from '../content/pt/labels.json';
import englishLabels from '../content/en/labels.json';
import languageNames from '../content/languages.json';
import studyGroups from '../website/study-groups.json';
import { expo } from './app.json';
import type { Message } from '../scripts/parse-message';
import { dayKey, fillPlan, type Plan } from './plan';
import { bookName, completeLabels, findMessage, originalLink, shareLink, withOriginal, type Book } from './language';
import { isDownloaded, loadLanguage } from './download';
import { toggleFavourite } from './favourites';
import { readable, timeText, uses24Hours } from './text';


// UC-12: every language in the list has a name, whether or not it is downloaded yet.
const names: Record<string, { name: string }> = languageNames;

// UC-05: Portuguese is the original; translations may leave a message out, so the plan uses the Portuguese ids.
const portuguese = (portugueseContent.messages as Message[]).map(readable);
// UC-12: other languages are added once they are downloaded.
const translations: Record<string, Message[]> = { pt: portuguese, en: englishContent.messages as Message[] };
const books = portugueseContent.books;
// UC-05: the app's text in each language, with English filling any text a language lacks.
// UC-12: a downloaded language adds its own labels.
const labelPackages: Record<string, Record<string, string>> = { en: englishLabels, pt: portugueseLabels };
const labelsIn = (language: string) => completeLabels(englishLabels, labelPackages[language] ?? {});
const bookTranslations: Record<string, Book[]> = { pt: books, en: englishContent.books };

function bookNameIn(language: string, slug: string): string {
  return bookName(slug, bookTranslations[language] ?? [], books);
}

function messageIn(language: string, id: number | undefined): Message | undefined {
  return findMessage(id, translations[language] ?? [], portuguese);
}

// UC-12: a language that is not in the app is read from the phone, or downloaded, before it is used.
// Returns false when it can't be, for example offline before the first download.
async function prepareLanguage(language: string): Promise<boolean> {
  if (translations[language]) return true;
  try {
    const content = await loadLanguage(language);
    translations[language] = content.messages;
    labelPackages[language] = content.labels;
    return true;
  } catch {
    return false;
  }
}

// UC-05, UC-08, UC-09: saved on the phone. The language starts as English, whatever the phone's language.
type Settings = { hour: number; minute: number; enabled: boolean; language: string };
const DEFAULT_SETTINGS: Settings = {
  hour: 8,
  minute: 0,
  enabled: true,
  language: 'en',
};

async function loadSettings(): Promise<Settings> {
  const saved = await AsyncStorage.getItem('settings');
  return { ...DEFAULT_SETTINGS, ...(saved ? JSON.parse(saved) : {}) };
}

// Show notifications even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

function notificationContent(message: Message) {
  return { title: message.title, body: message.paragraphs[0], data: { id: message.id } };
}

// UC-01: give each upcoming day a message and schedule one notification per day at the chosen time.
// Returns false when the phone blocks notifications for the app.
async function scheduleDays(settings: Settings): Promise<{ plan: Plan; allowed: boolean }> {
  const saved = await AsyncStorage.getItem('plan');
  const plan = fillPlan(saved ? JSON.parse(saved) : {}, portuguese.map((m) => m.id), new Date());
  await AsyncStorage.setItem('plan', JSON.stringify(plan));

  // Expo Go can't create channels (#90); Android then uses expo-notifications' fallback channel.
  await Notifications.setNotificationChannelAsync('daily', {
    name: labelsIn(settings.language).dailyMessage,
    importance: Notifications.AndroidImportance.HIGH,
  }).catch(() => {});
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!settings.enabled) return { plan, allowed: true };
  const { granted } = await Notifications.requestPermissionsAsync();
  if (!granted) return { plan, allowed: false };

  const now = new Date();
  let scheduled = 0;
  for (const [day, id] of Object.entries(plan).sort()) {
    if (day.length !== 10) continue; // skip extra messages like '2026-10-16 +1'
    const [year, month, date] = day.split('-').map(Number);
    const at = new Date(year, month - 1, date, settings.hour, settings.minute);
    const message = messageIn(settings.language, id);
    if (at <= now || !message || scheduled === 14) continue;
    await Notifications.scheduleNotificationAsync({
      content: notificationContent(message),
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'daily' },
    });
    scheduled++;
  }
  return { plan, allowed: true };
}

// The same colours as the website: a clear spring's cool paper, slate ink and teal, and its dark version at night.
const lightColors = { paper: '#f6f8f7', ink: '#1d2b2c', muted: '#566464', spring: '#17605b', rule: '#d3dfdc', warning: '#a3261b' };
const darkColors = { paper: '#101718', ink: '#dde7e5', muted: '#9aa9a8', spring: '#79c2b8', rule: '#2a3a3a', warning: '#f08a80' };

// The colours and styles for the phone's light or dark setting.
function useTheme() {
  const colors = useColorScheme() === 'dark' ? darkColors : lightColors;
  return { colors, styles: makeStyles(colors) };
}

// #190: the top bar starts below the phone's status bar, and the menu opens right under the bar.
const BAR_TOP = (StatusBar.currentHeight ?? 24) + 24;
const MENU_TOP = BAR_TOP + 44;

// A full-width button. The main action is filled; the others are outlined.
function Action({ title, onPress, main = false }: { title: string; onPress: () => void; main?: boolean }) {
  const { styles } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.action, main && styles.mainAction, pressed && styles.pressed]}
    >
      <Text style={[styles.actionText, main && styles.mainActionText]}>{title}</Text>
    </Pressable>
  );
}

// Every screen: the app's name fixed at the top, so people always know which app this is,
// and the page scrolling under it.
function Screen({ action, children }: { action?: ReactNode; children: ReactNode }) {
  const { colors, styles } = useTheme();
  return (
    <View style={styles.app}>
      <StatusBar barStyle={colors === darkColors ? 'light-content' : 'dark-content'} />
      <View style={styles.appBar}>
        <Image source={require('./assets/icon.png')} style={styles.appIcon} />
        <Text style={styles.appName}>{expo.name}</Text>
        {action}
      </View>
      <ScrollView contentContainerStyle={styles.page}>{children}</ScrollView>
    </View>
  );
}

// The options in the menu at the top right, each opening its own screen.
const MENU = [
  { label: 'index', screen: 'index' },
  { label: 'favourites', screen: 'favourites' },
  { label: 'studyGroups', screen: 'study-groups' },
  { label: 'settings', screen: 'settings' },
] as const;

// The menu button: three bars, like the website's.
function MenuButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { styles } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.menuButton}>
      <View style={styles.bar} />
      <View style={styles.bar} />
      <View style={styles.bar} />
    </Pressable>
  );
}

// The round button that shows a random message. "⇄" is a plain symbol, drawn the same on every phone (not an emoji).
function RandomButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { styles } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.randomButton}>
      <Text style={styles.randomButtonText}>⇄</Text>
    </Pressable>
  );
}

export default function App() {
  const { colors, styles } = useTheme();
  const [messageId, setMessageId] = useState<number>();
  const [todayId, setTodayId] = useState<number>(); // UC-03.7: today's message, to find it again after others
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [allowed, setAllowed] = useState(true);
  const [screen, setScreen] = useState<'message' | 'settings' | 'index' | 'favourites' | 'study-groups'>('message');
  const [indexBook, setIndexBook] = useState<string>(); // UC-20: the book picked on the index
  const [showOriginal, setShowOriginal] = useState(false); // UC-18: the Portuguese text after each paragraph
  const [favourites, setFavourites] = useState<number[]>([]); // UC-13: saved on the phone
  const [saveFailed, setSaveFailed] = useState(false); // UC-13.9: the favourites couldn't be saved
  const [menuOpen, setMenuOpen] = useState(false);
  const [downloading, setDownloading] = useState<string>(); // UC-12: the language being downloaded
  const [failedDownload, setFailedDownload] = useState<string>(); // UC-12.4: the language that couldn't be
  const tapped = Notifications.useLastNotificationResponse();
  // The same reading font as the website; nothing is shown until it is loaded, so the text doesn't jump.
  const [fontsLoaded] = useFonts({ Literata_400Regular, Literata_400Regular_Italic, Literata_600SemiBold });

  // On open, and when the app comes back to the front on a new day (UC-03.4):
  // top up the schedule and show today's message.
  useEffect(() => {
    let shownDay = '';
    function showToday() {
      const today = dayKey(new Date());
      if (today === shownDay) return;
      const isNewDay = shownDay !== '';
      shownDay = today;
      AsyncStorage.getItem('favourites').then((saved) => setFavourites(saved ? JSON.parse(saved) : []));
      loadSettings().then(async (saved) => {
        // UC-12.8: English when the saved language can't be read or downloaded again.
        if (!(await prepareLanguage(saved.language))) saved.language = 'en';
        setSettings(saved);
        const { plan, allowed } = await scheduleDays(saved);
        setAllowed(allowed);
        setTodayId(plan[today]);
        // On the first open, a message opened from a notification (UC-02) stays.
        setMessageId((current) => (isNewDay ? plan[today] : (current ?? plan[today])));
      });
    }
    showToday();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') showToday();
    });
    return () => subscription.remove();
  }, []);

  // UC-02: tapping a notification shows that message.
  useEffect(() => {
    const id = tapped?.notification.request.content.data?.id;
    if (typeof id === 'number') setMessageId(id);
  }, [tapped]);

  // #189: the phone's Back button goes back one step, like "Back" on screen; on the message it closes the app.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'message') return false;
      if (screen === 'index' && indexBook) setIndexBook(undefined);
      else setScreen('message');
      return true;
    });
    return () => subscription.remove();
  }, [screen, indexBook]);

  // UC-05.3: the current message follows the chosen language.
  const message = messageIn(settings.language, messageId);
  const t = labelsIn(settings.language);
  const isTranslation = !!message && !portuguese.includes(message);

  // UC-05.3, UC-08, UC-09: save the change and reschedule; each day keeps its message.
  async function changeSettings(next: Settings) {
    setSettings(next);
    await AsyncStorage.setItem('settings', JSON.stringify(next));
    setAllowed((await scheduleDays(next)).allowed);
  }

  // UC-05.3, UC-12.2: switch to a language, downloading it first when it is not on the phone yet.
  async function chooseLanguage(language: string) {
    setFailedDownload(undefined);
    setDownloading(language);
    const ready = await prepareLanguage(language);
    setDownloading(undefined);
    if (ready) await changeSettings({ ...settings, language });
    else setFailedDownload(language);
  }

  function pickTime() {
    DateTimePickerAndroid.open({
      mode: 'time',
      is24Hour: uses24Hours(),
      value: new Date(2000, 0, 1, settings.hour, settings.minute),
      onChange: (event, date) => {
        if (event.type === 'set' && date) changeSettings({ ...settings, hour: date.getHours(), minute: date.getMinutes() });
      },
    });
  }

  // UC-13: add the message to the favourites, or take it out, and save the list.
  // UC-13.9: when it can't be saved, the list stays as it was and the reader is told.
  async function changeFavourite(id: number) {
    const next = toggleFavourite(favourites, id);
    try {
      await AsyncStorage.setItem('favourites', JSON.stringify(next));
      setFavourites(next);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }

  // UC-04: show a different, random message.
  function showAnother() {
    const others = portuguese.filter((m) => m.id !== messageId);
    setMessageId(others[Math.floor(Math.random() * others.length)].id);
  }

  // UC-20.9: show a random message of one book.
  function showRandomFromBook(book: string) {
    const inBook = portuguese.filter((m) => m.book === book);
    setMessageId(inBook[Math.floor(Math.random() * inBook.length)].id);
    setScreen('message');
  }

  // UC-06: title, body, signature and link through the system share sheet.
  function share() {
    if (!message) return;
    const text = [message.title, ...message.paragraphs, message.signature, shareLink(message.slug, settings.language)].filter(Boolean).join('\n\n');
    Share.share({ message: text });
  }

  // For testing: the same notification in 10 seconds instead of waiting for 08:00.
  async function sendTest() {
    if (!message) return;
    await Notifications.scheduleNotificationAsync({
      content: notificationContent(message),
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 10, channelId: 'daily' },
    });
  }

  // UC-03.8: until the message and the font are ready, the app's icon on the page's colour, not a blank screen.
  if (!message || !fontsLoaded) {
    return (
      <View style={[styles.app, styles.loading]}>
        <Image source={require('./assets/icon.png')} style={styles.appIcon} />
      </View>
    );
  }

  // The menu is on every screen: the button in the top bar, and the list that opens under it.
  const menuButton = <MenuButton label={t.menu} onPress={() => setMenuOpen(true)} />;
  // The menu opens under the button at the top right; tapping outside closes it.
  const menuModal = (
    <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
      <Pressable style={styles.backdrop} onPress={() => setMenuOpen(false)}>
        <View style={styles.menu}>
          {MENU.map((item) => (
            <Pressable
              key={item.screen}
              accessibilityRole="button"
              onPress={() => {
                setMenuOpen(false);
                setScreen(item.screen);
              }}
              style={({ pressed }) => [styles.menuItem, pressed && styles.pressed]}
            >
              <Text style={styles.menuItemText}>{t[item.label]}</Text>
            </Pressable>
          ))}
        </View>
      </Pressable>
    </Modal>
  );

  // UC-20: the books at the top; picking one lists its messages.
  if (screen === 'index') {
    const bookMessages = portuguese.filter((m) => m.book === indexBook).map((m) => messageIn(settings.language, m.id)!);
    return (
      <Screen action={menuButton}>
        {menuModal}
        {indexBook ? (
          <View style={styles.bookHeading}>
            <Text style={styles.bookTitle}>{bookNameIn(settings.language, indexBook)}</Text>
            <RandomButton label={t.getInspired} onPress={() => showRandomFromBook(indexBook)} />
          </View>
        ) : (
          <>
            <Text style={styles.title}>{t.index}</Text>
            <View style={styles.actions}>
              {books.map((book) => (
                <View key={book.slug} style={styles.bookRow}>
                  <View style={styles.bookAction}>
                    <Action title={bookNameIn(settings.language, book.slug)} onPress={() => setIndexBook(book.slug)} />
                  </View>
                  <RandomButton label={t.getInspired} onPress={() => showRandomFromBook(book.slug)} />
                </View>
              ))}
            </View>
          </>
        )}
        {bookMessages.map((m) => (
          <Text
            key={m.id}
            style={styles.indexItem}
            onPress={() => {
              setMessageId(m.id);
              setScreen('message');
            }}
          >
            {m.title}
          </Text>
        ))}
        <View style={styles.backButton}>
          <Action title={t.back} onPress={() => (indexBook ? setIndexBook(undefined) : setScreen('message'))} />
        </View>
      </Screen>
    );
  }

  // UC-13: the favourite messages, in the order they were added; tapping a title opens it.
  if (screen === 'favourites') {
    return (
      <Screen action={menuButton}>
        {menuModal}
        <Text style={styles.title}>{t.favourites}</Text>
        {favourites.length === 0 && <Text style={styles.paragraph}>{t.noFavourites}</Text>}
        {favourites.map((id) => (
          <Text
            key={id}
            style={styles.indexItem}
            onPress={() => {
              setMessageId(id);
              setScreen('message');
            }}
          >
            {(translations[settings.language]?.find((m) => m.id === id) ?? translations.en.find((m) => m.id === id) ?? messageIn('pt', id))?.title}
          </Text>
        ))}
        <View style={styles.backButton}>
          <Action title={t.back} onPress={() => setScreen('message')} />
        </View>
      </Screen>
    );
  }

  // UC-19: links to Spiritist organizations that hold study meetings, the same as the website.
  if (screen === 'study-groups') {
    return (
      <Screen action={menuButton}>
        {menuModal}
        <Text style={styles.title}>{t.studyGroups}</Text>
        <Text style={styles.paragraph}>{t.studyGroupsIntro}</Text>
        <View style={styles.actions}>
          {studyGroups.map((group) => (
            <Action key={group.url} title={group.name} onPress={() => Linking.openURL(group.url)} />
          ))}
          <Action title={t.back} onPress={() => setScreen('message')} main />
        </View>
      </Screen>
    );
  }

  if (screen === 'settings') {
    return (
      <Screen action={menuButton}>
        {menuModal}
        <Text style={styles.title}>{t.settings}</Text>
        <View style={styles.settings}>
          <Text style={styles.label}>{t.language}</Text>
          {Object.entries(names).map(([language, { name }]) => (
            <Action
              key={language}
              title={
                language === downloading
                  ? `${t.downloading} ${name}…`
                  : translations[language] || isDownloaded(language)
                    ? name
                    : `${name} (${t.download})`
              }
              onPress={() => chooseLanguage(language)}
              main={language === settings.language}
            />
          ))}
          {failedDownload && (
            <Text style={styles.warning}>
              {names[failedDownload].name} {t.downloadFailed}
            </Text>
          )}
          <View style={[styles.row, styles.section]}>
            <Text style={styles.label}>{t.dailyNotification}</Text>
            <Switch
              value={settings.enabled}
              onValueChange={(enabled) => changeSettings({ ...settings, enabled })}
              trackColor={{ true: colors.spring }}
            />
          </View>
          {settings.enabled && (
            <Action
              title={`${t.time}: ${timeText(settings.hour, settings.minute)}`}
              onPress={pickTime}
            />
          )}
          {settings.enabled && !allowed && (
            <View>
              <Text style={styles.warning}>{t.notificationsBlocked}</Text>
              <Action title={t.openPhoneSettings} onPress={() => Linking.openSettings()} />
            </View>
          )}
          <Action title={t.testNotification} onPress={sendTest} />
          <Action title={t.back} onPress={() => setScreen('message')} main />
        </View>
      </Screen>
    );
  }

  // UC-18: a translation can show the Portuguese original after each paragraph.
  const [disclaimerBefore, disclaimerAfter] = t.disclaimer.split('fonteviva.org'); // the disclaimer links its one mention of the site
  const original = messageIn('pt', message.id)!;
  const comparing = isTranslation && showOriginal;
  const paragraphs = comparing
    ? withOriginal(message.paragraphs, original.paragraphs)
    : message.paragraphs.map((text) => ({ text, isOriginal: false }));

  // UC-18: the "Original" switch sits in the fixed top bar, so it stays in reach while reading.
  const originalSwitch = isTranslation ? (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: showOriginal }}
      onPress={() => setShowOriginal(!showOriginal)}
      hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
      style={[styles.pill, showOriginal && styles.pillOn]}
    >
      <Text style={[styles.pillText, showOriginal && styles.pillTextOn]}>{t.original}</Text>
    </Pressable>
  ) : null;

  return (
    <Screen
      action={
        <>
          {originalSwitch}
          {menuButton}
        </>
      }
    >
      {menuModal}
      <View style={styles.titleRow}>
        <Text style={[styles.title, styles.titleText]}>{message.title}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={favourites.includes(message.id) ? t.removeFavourite : t.favourite}
          onPress={() => changeFavourite(message.id)}
          style={styles.star}
        >
          <Text style={styles.starText}>{favourites.includes(message.id) ? '★' : '☆'}</Text>
        </Pressable>
      </View>
      {saveFailed && <Text style={styles.warning}>{t.favouriteNotSaved}</Text>}
      {comparing && <Text style={[styles.paragraph, styles.original]}>{original.title}</Text>}
      <Text style={styles.source}>
        {message.id === todayId && `${t.today} · `}
        {bookNameIn(settings.language, message.book ?? '')} · {message.chapter}
      </Text>
      {paragraphs.map((paragraph, i) => (
        <Text key={i} style={paragraph.isOriginal ? [styles.paragraph, styles.original] : i === 0 ? [styles.paragraph, styles.epigraph] : styles.paragraph}>
          {paragraph.text}
        </Text>
      ))}
      {message.signature && <Text style={styles.signature}>{message.signature}</Text>}
      <View style={styles.actions}>
        <Action title={t.anotherMessage} onPress={showAnother} main />
        {todayId !== undefined && message.id !== todayId && <Action title={t.todaysMessage} onPress={() => setMessageId(todayId)} />}
        <Action title={t.share} onPress={share} />
        <Action title={t.readOriginal} onPress={() => Linking.openURL(originalLink(message.url, settings.language))} />
      </View>
      <Text style={styles.disclaimer}>
        {disclaimerBefore}
        <Text style={styles.link} onPress={() => Linking.openURL(originalLink(message.url, settings.language))}>
          fonteviva.org
        </Text>
        {disclaimerAfter}
        {isTranslation && ` ${t.translationDisclaimer}`}
      </Text>
    </Screen>
  );
}

function makeStyles(colors: typeof lightColors) {
  return StyleSheet.create({
    app: { flex: 1, backgroundColor: colors.paper },
    loading: { alignItems: 'center', justifyContent: 'center' },
    appBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: BAR_TOP, paddingBottom: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderColor: colors.rule },
    appIcon: { width: 28, height: 28, borderRadius: 6 },
    appName: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.ink },
    page: { padding: 24, paddingBottom: 48 },
    title: { fontFamily: 'Literata_600SemiBold', fontSize: 34, lineHeight: 42, letterSpacing: -0.5, color: colors.ink, marginBottom: 6 },
    titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    titleText: { flex: 1 },
    star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    starText: { fontSize: 30, color: colors.spring },
    source: { fontSize: 14, marginTop: 16, color: colors.muted, marginBottom: 28 },
    paragraph: { fontFamily: 'Literata_400Regular', fontSize: 19, lineHeight: 31, color: colors.ink, marginBottom: 16 },
    signature: { fontFamily: 'Literata_400Regular_Italic', fontSize: 19, color: colors.ink, textAlign: 'right', marginTop: 12 },
    actions: { gap: 12, marginTop: 40 },
    action: { minHeight: 52, borderRadius: 26, borderWidth: 1.5, borderColor: colors.spring, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
    mainAction: { backgroundColor: colors.spring },
    pressed: { opacity: 0.7, transform: [{ scale: 0.98 }] },
    actionText: { fontSize: 17, fontWeight: '600', color: colors.spring },
    mainActionText: { color: colors.paper },
    menuButton: { width: 40, height: 48, marginVertical: -10, marginRight: -8, alignItems: 'center', justifyContent: 'center', gap: 5 },
    bar: { width: 22, height: 2, borderRadius: 1, backgroundColor: colors.ink },
    backdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.15)' },
    menu: { position: 'absolute', top: MENU_TOP, right: 16, minWidth: 200, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.rule, elevation: 6, shadowColor: colors.ink },
    menuItem: { paddingVertical: 14, paddingHorizontal: 20 },
    menuItemText: { fontSize: 17, color: colors.ink },
    settings: { gap: 12, marginTop: 24 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, borderBottomWidth: 1, borderColor: colors.rule },
    label: { fontSize: 18, color: colors.ink },
    section: { marginTop: 20 },
    warning: { color: colors.warning, marginBottom: 8 },
    pill: { alignSelf: 'flex-start', borderWidth: 1.5, borderColor: colors.spring, borderRadius: 18, paddingVertical: 4, paddingHorizontal: 12 },
    pillOn: { backgroundColor: colors.spring },
    pillText: { fontSize: 14, fontWeight: '600', color: colors.spring },
    pillTextOn: { color: colors.paper },
    epigraph: { fontFamily: 'Literata_400Regular_Italic' },
    original: { fontFamily: 'Literata_400Regular_Italic', color: colors.muted, borderLeftWidth: 3, borderColor: colors.rule, paddingLeft: 12 },
    link: { textDecorationLine: 'underline', color: colors.spring },
    disclaimer: { fontSize: 13, color: colors.muted, marginTop: 24 },
    backButton: { marginTop: 32 },
    bookTitle: { fontFamily: 'Literata_600SemiBold', fontSize: 24, letterSpacing: -0.3, color: colors.ink, flexShrink: 1 },
    bookHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 },
    bookRow: { flexDirection: 'row', gap: 8 },
    bookAction: { flex: 1 },
    randomButton: { width: 52, height: 52, borderRadius: 26, borderWidth: 1.5, borderColor: colors.spring, alignItems: 'center', justifyContent: 'center' },
    randomButtonText: { fontSize: 24, color: colors.spring },
    indexItem: { fontFamily: 'Literata_400Regular', fontSize: 18, color: colors.spring, paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.rule },
  });
}
