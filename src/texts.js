// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget (src/widgets.js):
// connection status, errors, state words (features, scene variables, widget
// rows) and the "Test the connection" report. Four languages, the four of the
// Gladys interface; German says "du", Spanish "usted". test/i18n.test.js
// checks every table.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './wd/client.js';

export const LANGUAGE_FALLBACK = 'en';

/** The text of a multi-language object in a language, English otherwise. */
export const pick = (text, language) =>
  text?.[language] ?? text?.[LANGUAGE_FALLBACK] ?? Object.values(text ?? {})[0] ?? '';

/** "Name: detail", with the French space before the colon. */
export const labelled = (name, detail, language) =>
  language === 'fr' ? `${name} : ${detail}` : `${name}: ${detail}`;

/** The same text built in every language. */
export const everyLanguage = (build) =>
  Object.fromEntries(['en', 'fr', 'de', 'es'].map((language) => [language, build(language)]));

/** An error whose message is the multi-language object: Gladys shows it in red. */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  notConfigured: {
    en: 'Enter the address of the NAS and the admin password in the configuration.',
    fr: "Saisissez l'adresse du NAS et le mot de passe admin dans la configuration.",
    de: 'Gib die Adresse des NAS und das Admin-Passwort in der Konfiguration ein.',
    es: 'Introduzca la dirección del NAS y la contraseña de administrador en la configuración.',
  },
  invalidAddress: {
    en: 'Address not understood, e.g. 192.168.1.50 or https://192.168.1.50',
    fr: 'Adresse incomprise, ex. 192.168.1.50 ou https://192.168.1.50',
    de: 'Adresse nicht verstanden, z. B. 192.168.1.50 oder https://192.168.1.50',
    es: 'Dirección no válida, p. ej. 192.168.1.50 o https://192.168.1.50',
  },
};

// One short explanation per error kind (src/wd/client.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'does not answer (is it on, is the address right?)',
    fr: "ne répond pas (est-il allumé, l'adresse est-elle juste ?)",
    de: 'antwortet nicht (ist es an, stimmt die Adresse?)',
    es: 'no responde (¿está encendido, es correcta la dirección?)',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'user name or password refused; fix them, then save',
    fr: "nom d'utilisateur ou mot de passe refusé ; corrigez-les puis enregistrez",
    de: 'Benutzername oder Passwort abgelehnt; korrigiere sie und speichere',
    es: 'nombre de usuario o contraseña rechazados; corríjalos y guarde',
  },
  [ERROR_KINDS.NOT_WD]: {
    en: 'no My Cloud OS web interface at this address',
    fr: "pas d'interface web My Cloud OS à cette adresse",
    de: 'keine My-Cloud-OS-Weboberfläche unter dieser Adresse',
    es: 'no hay interfaz web de My Cloud OS en esta dirección',
  },
  [ERROR_KINDS.HTTPS]: {
    en: 'the NAS only accepts HTTPS: enter https:// before the address',
    fr: "le NAS n'accepte que HTTPS : saisissez https:// devant l'adresse",
    de: 'das NAS akzeptiert nur HTTPS: Gib https:// vor der Adresse ein',
    es: 'el NAS solo acepta HTTPS: escriba https:// delante de la dirección',
  },
  [ERROR_KINDS.BUSY]: {
    en: 'admin session in use in the web interface; paused 15 min',
    fr: "session admin utilisée dans l'interface web ; pause de 15 min",
    de: 'Admin-Sitzung in der Weboberfläche belegt; 15 Min. Pause',
    es: 'sesión de administrador en uso en la interfaz web; pausa de 15 min',
  },
  [ERROR_KINDS.HTTP]: {
    en: 'unexpected answer, see the logs',
    fr: 'réponse inattendue, voir les logs',
    de: 'unerwartete Antwort, sieh in den Protokollen nach',
    es: 'respuesta inesperada, consulte los registros',
  },
};

// The state of a disk (src/wd/model.js DISK_STATES), in words.
export const DISK_STATE_TEXT = {
  healthy: { en: 'Healthy', fr: 'Sain', de: 'Intakt', es: 'Correcto' },
  sleeping: { en: 'Asleep', fr: 'En veille', de: 'Im Ruhezustand', es: 'En reposo' },
  hot: { en: 'Too hot', fr: 'Trop chaud', de: 'Zu heiß', es: 'Demasiado caliente' },
  missing: { en: 'Not detected', fr: 'Non détecté', de: 'Nicht erkannt', es: 'No detectado' },
  unhealthy: { en: 'Unhealthy', fr: 'Défectueux', de: 'Fehlerhaft', es: 'Defectuoso' },
  failed: { en: 'Failed', fr: 'En panne', de: 'Ausgefallen', es: 'Averiado' },
};

// The state of a volume (src/wd/model.js VOLUME_STATES), in words.
export const VOLUME_STATE_TEXT = {
  mounted: { en: 'Mounted', fr: 'Monté', de: 'Eingebunden', es: 'Montado' },
  locked: { en: 'Locked', fr: 'Verrouillé', de: 'Gesperrt', es: 'Bloqueado' },
  unmounted: { en: 'Not mounted', fr: 'Non monté', de: 'Nicht eingebunden', es: 'No montado' },
};

// "Disk 1", for the scene variables and the widget rows.
export const DISK_TEXT = { en: 'Disk', fr: 'Disque', de: 'Festplatte', es: 'Disco' };

// The level of a NAS alert (src/wd/model.js ALERT_LEVELS), in words.
export const ALERT_LEVEL_TEXT = {
  critical: { en: 'Critical', fr: 'Critique', de: 'Kritisch', es: 'Crítica' },
  warning: { en: 'Warning', fr: 'Avertissement', de: 'Warnung', es: 'Advertencia' },
  info: { en: 'Information', fr: 'Information', de: 'Information', es: 'Información' },
};

// The "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    firmware: (version) => `firmware ${version}`,
    ok: 'connected',
    volumes: (count) => `${count} volume(s)`,
    disks: (count) => `${count} disk(s)`,
  },
  fr: {
    firmware: (version) => `micrologiciel ${version}`,
    ok: 'connecté',
    volumes: (count) => `${count} volume(s)`,
    disks: (count) => `${count} disque(s)`,
  },
  de: {
    firmware: (version) => `Firmware ${version}`,
    ok: 'verbunden',
    volumes: (count) => `${count} Volume(s)`,
    disks: (count) => `${count} Festplatte(n)`,
  },
  es: {
    firmware: (version) => `firmware ${version}`,
    ok: 'conectado',
    volumes: (count) => `${count} volumen(es)`,
    disks: (count) => `${count} disco(s)`,
  },
};

const LOCALES = { en: 'en-US', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };

export const formatNumber = (value, language, digits = 1) =>
  new Intl.NumberFormat(LOCALES[language] ?? LOCALES.en, {
    maximumFractionDigits: digits,
  }).format(value);

export const formatPercent = (value, language) => `${formatNumber(value, language, 0)} %`;
