# WD My Cloud

Suivez un NAS Western Digital **My Cloud** (My Cloud OS 5 : EX2 Ultra, PR2100,
PR4100, EX4100, DL2100, DL4100, Mirror Gen 2…) dans Gladys : espace utilisé,
disques et leur température, volumes et alertes du NAS. Tout reste sur votre
réseau local : l'intégration parle à l'interface web du NAS, le cloud
mycloud.com n'est ni nécessaire ni contacté. Lecture seule : rien n'est jamais
modifié sur le NAS.

> **Développée sans le matériel : retours bienvenus.** L'intégration suit ce que
> le projet libre wdnas_client lit sur un My Cloud EX2 Ultra ; dites-nous comment
> elle se comporte avec le vôtre sur
> [GitHub](https://github.com/guim31/gladys-wd-mycloud/issues).

Non affiliée à Western Digital. My Cloud est une marque de Western Digital.

## Ce que vous obtenez

Un appareil, le NAS, proposé dans l'onglet **Découverte** de l'intégration.

### Le NAS

- **En ligne** : 1 tant que le NAS répond.
- **Espace utilisé** et **Espace libre**, en % de l'ensemble des volumes.
- **Processeur** et **Mémoire** : charge, en %.
- **Micrologiciel** : la version de My Cloud OS.

### Volumes

Pour chaque volume (ici `Volume_1`) : **État Volume_1** (Monté, Verrouillé, Non
monté) et **Alerte Volume_1** (1 quand il est verrouillé ou non monté).

### Disques

Pour chaque baie : **Température disque 1**, **État disque 1** et
**Alerte disque 1**. Les états sont Sain, En veille, Trop chaud, Non détecté, Défectueux
et En panne ; l'alerte vaut 1 pour les quatre derniers. Un disque en veille
n'envoie pas de température : la dernière reste. Les fonctionnalités suivent la
baie, pas le disque : un disque remplacé garde l'historique.

## Avant de commencer

### Le compte administrateur

L'API locale de My Cloud OS exige un compte **administrateur** : celui de
l'interface web (souvent `admin`), avec son mot de passe local (pas celui de
mycloud.com).

### Une session à la fois

My Cloud OS ne garde qu'une session web pour le compte administrateur. Gladys
garde sa session d'un relevé à l'autre et se connecte donc rarement ; mais
pendant que vous travaillez dans l'interface web, chacun peut fermer la session
de l'autre. Quand la session de Gladys se ferme de nouveau peu après une
connexion, Gladys cesse de se connecter pendant 15 minutes pour vous laisser
travailler. Une fréquence de relevé plus lente aide aussi.

## Configuration

1. **Adresse du NAS** : l'adresse saisie dans le navigateur, `192.168.1.50` ou le
   nom du NAS. Si le NAS n'accepte que HTTPS, saisissez `https://192.168.1.50`
   (son certificat auto-signé est accepté).
2. **Nom de l'administrateur** et **Mot de passe**.
3. **Fréquence de relevé** : toutes les 1, 2 (par défaut), 5 ou 10 minutes.
4. **Langue des noms et des états** : la langue des noms des fonctionnalités,
   des états et des variables de scène (Gladys ne la transmet pas à
   l'intégration). Les noms sont figés à l'ajout de l'appareil.

Ouvrez ensuite l'onglet **Découverte** et ajoutez le NAS. Un disque ou un volume
ajouté plus tard apparaît comme une mise à jour de l'appareil dans cet onglet.

## Scènes

Quatre déclencheurs, émis par l'intégration que le NAS soit ajouté à Gladys ou
non :

- **Problème de disque** : un disque devient Trop chaud, Non détecté, Défectueux
  ou En panne ; de nouveau s'il empire. Filtre : la **Baie**. Variables : NAS,
  Disque, Modèle, État, Température (°C).
- **Problème de volume** : un volume devient Verrouillé ou Non monté.
  Variables : NAS, Volume, État.
- **Alerte du NAS** : une nouvelle alerte apparaît dans les notifications de My
  Cloud OS (panne de ventilateur, température, volume presque plein, disque,
  mise à jour…). Filtre : le **Niveau** (Critique, Avertissement, Information).
  Variables : NAS, Niveau, Message, Détails, Code de l'alerte. Les alertes déjà
  présentes au démarrage de l'intégration ne sont pas annoncées.
- **NAS injoignable** : le NAS n'a pas répondu à deux relevés de suite (à 20
  secondes environ) ; une fois, jusqu'à ce qu'il réponde de nouveau.

Exemple : « Quand une **Alerte du NAS** de niveau Critique arrive, envoie-moi
son Message ».

## Widget du tableau de bord

Le widget **WD My Cloud** affiche l'espace utilisé, la charge du processeur et
de la mémoire et le disque le plus chaud, puis les disques et les volumes,
problèmes en tête, et le micrologiciel. Le bouton **Actualiser** relit le NAS
aussitôt. Le réglage **Masquer** retire le processeur, la mémoire, le disque le
plus chaud, la liste ou le bouton.

## Tester la connexion

L'action **Tester la connexion** de la page de l'intégration lit le NAS aussitôt
et indique ce qu'elle a trouvé (modèle, micrologiciel, volumes, disques), ou
pourquoi elle a échoué. Elle réessaie aussi un mot de passe refusé.

## Limites

- Ni vitesse du ventilateur ni température du système : l'API utilisée ne les
  donne pas. Une panne de ventilateur ou une surchauffe arrive tout de même en
  **Alerte du NAS**.
- Pas d'information « mise à jour disponible » sur OS 5 : la version du
  micrologiciel est affichée, et My Cloud OS annonce les nouvelles versions par
  ses alertes.
- L'espace est le total de tous les volumes : cette API ne donne pas
  l'occupation de chaque volume.
- Les My Cloud Home et les My Cloud à une baie (OS 3, fin de support) ne sont
  pas la cible : OS 3 est essayé, sans garantie.
- Le niveau d'une alerte vient de son code My Cloud OS (0xxx critique, 1xxx
  avertissement, 2xxx information) quand le NAS ne le nomme pas.

## Dépannage

- **ne répond pas** : vérifiez l'adresse dans un navigateur sur le même réseau,
  et que le NAS est allumé.
- **nom d'utilisateur ou mot de passe refusé** : utilisez le compte
  administrateur et son mot de passe local, puis enregistrez la configuration.
  Gladys ne réessaie pas seule un mot de passe refusé, pour ne pas bloquer le
  compte.
- **le NAS n'accepte que HTTPS** : saisissez `https://` devant l'adresse.
- **session admin utilisée dans l'interface web** : vous êtes connecté à
  l'interface web ; Gladys réessaie 15 minutes plus tard, ou aussitôt avec
  **Tester la connexion**.
- Logs détaillés : réglez `LOG_LEVEL=debug` sur l'intégration.

## Retours

Développée sans le matériel, d'après l'API que documente
[J-shw/wdnas_client](https://github.com/J-shw/wdnas_client) (MIT). Questions,
réponses de votre NAS (anonymisées) et modèles qui fonctionnent :
[issues GitHub](https://github.com/guim31/gladys-wd-mycloud/issues).
