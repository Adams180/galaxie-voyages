# Galaxie Voyages · Exploitation du site

## Se connecter

Ouvrez **Administration** à l’adresse `/fr/admin`. Utilisez votre adresse personnelle approuvée. Le lien de connexion est à usage unique et expire après quinze minutes. Pour récupérer un accès, demandez un nouveau lien. Pour une opération sensible, déconnectez-vous et reconnectez-vous afin de confirmer votre identité.

Open `/en/admin` for the English interface. Access is invitation-only. Escalate delivery and account issues to the corporate administrator.

## Publication

- **Actualités** ouvre l’éditeur d’articles. Enregistrez le brouillon, vérifiez les versions française et anglaise puis publiez ou planifiez. La modération des commentaires dispose de son propre accès.
- Dans un module structuré, enregistrez puis ouvrez **Prévisualiser le brouillon**. Une politique peut imposer l’envoi en révision et l’approbation avant publication. La comparaison des révisions affiche les champs modifiés. Une restauration crée un brouillon.
- Dans **Itinéraires**, rattachez les agences existantes et renseignez uniquement les informations vérifiées. Laissez les horaires et la durée vides s’ils sont inconnus. Une liaison entre deux agences exige une publication de portée centrale.
- Dans **Agences**, corrigez les renseignements à la source. Le répertoire et les liens des itinéraires lisent cette fiche.
- Dans **Médiathèque**, sélectionnez jusqu’à dix photos avec un total de 3,5 Mo. Ajoutez les photos à un album, renseignez la description bilingue et publiez l’album. Une photo référencée dans une publication ou un brouillon actif ne peut pas être archivée.
- Les annonces ont une date de fin. Enregistrez les heures planifiées en UTC. La date visible dans l’historique suit le fuseau de Douala.

## Restitution et demandes

- **Objets et documents retrouvés** enregistre la date et le lieu, le minimum requis et l’agence qui détient l’objet. Un voyage inconnu reste vide. Ne placez aucun document d’identité dans la médiathèque.
- Un transfert comporte deux actes. L’agence d’origine le propose et l’agence destinataire confirme avoir reçu l’objet physiquement. À la remise, vérifiez le titulaire selon la procédure approuvée, consignez la validation de la demande puis la remise physique.
- **Messages et demandes** contient les demandes reçues lorsque la base est disponible. Affectez-les à l’agence compétente et consignez le suivi. La réception par le site et l’envoi par courriel sont des opérations distinctes.
- L’administration centrale peut suspendre la suppression des échanges liés à une demande close. Une fois le délai approuvé écoulé, la tâche de maintenance efface les données personnelles des demandes rejetées sans objet associé et des messages classés ou résolus. La référence et le journal restent disponibles.
- Les collaborateurs n’utilisent que les dossiers de leur portée. En cas de doute, utilisez le canal interne approuvé pour demander une décision centrale.

## Administration

| Responsabilité | Portée et accès |
| --- | --- |
| Super administrateur technique | Bootstrap hors application, configuration, administration centrale et historique. |
| Administration centrale | Comptes ordinaires, affectations et contenu global. |
| Publication et rédaction | Publication éditoriale autorisée ou préparation des brouillons selon le profil. |
| Informatique d’agence | Contenu local et médiathèque de l’agence attribuée. |
| Garde des objets | Registre, justificatifs privés et demandes dans la portée attribuée. |
| Modération | File de commentaires du site. |
| Service clientèle | Demandes et suivi dans la portée attribuée. |
| Consultation | Contenu et historique de la portée accordée. |

Invitez les collègues par leur nom et leur adresse approuvée. Les invitations durent 72 heures. Une invitation peut être renouvelée. Les rôles et les portées s’additionnent. L’administration centrale peut suspendre, révoquer ou renouveler un accès ordinaire. Utilisez **Révoquer les sessions** pour invalider les sessions actives. Les identités techniques sont gérées par la procédure de récupération et les propriétaires de l’infrastructure.

## Environment and provider checks

| Dependency | Exact qualification |
| --- | --- |
| Two newsroom identities | Add the two management-approved addresses to `NEWS_PUBLISHER_EMAILS`. Leave empty pending owner input. Verify both can sign in and that a different address receives a neutral response. |
| Admin bootstrap | Run the schema migration, then `node scripts/gv-db.mjs bootstrap "Approved full name"` once with `GV_BOOTSTRAP_EMAIL` and the migration credential supplied outside source control. Grant the ordinary corporate administrator in the app. |
| Sign-in mail | Set an environment-specific `AUTH_SECRET` and canonical `AUTH_URL`. Set `AUTH_EMAIL_FROM` and `GV_VERIFIED_SENDER_DOMAIN` to the approved sender. Verify a mailbox receives one signed link, and that reuse and expiry fail. |
| Email DNS | Verify a sending subdomain in Resend using the SPF/DKIM values Resend provides for that subdomain. Confirm DMARC policy with the domain administrator and verify the sender in the Resend console. Keep existing mailbox MX routing. Check an actual test message’s SPF, DKIM and DMARC and test an intentionally refused delivery. [Resend verified domains](https://resend.com/docs/dashboard/domains/introduction) |
| Enquiries | Confirm `CONTACT_TO` with management. The historical published address is `ghfsarl@yahoo.com`. Production email requires an explicit approved destination and verified `CONTACT_FROM`. No implicit sandbox sender. |
| Redis and Blob | Use independent Redis and Blob resources for preview and production. Confirm Redis access through real sign-in, scheduled article visibility, an article revision and comment approval. Check both Upstash REST naming conventions. Confirm public newsroom media in the configured Blob namespace. |
| PostgreSQL | Provision an isolated endpoint, enforce TLS and create separate migration and runtime roles. Test restoration into an isolated database. Paper custody policy and all owner scopes must be assigned before staff activation. |
| Identity evidence | Keep `GV_RECOVERY_APPROVED=false` until privacy and retention approval, jurisdiction, malware inspection, encryption key ownership and deletion are qualified. Verify actual scanner fail-closed operation before accepting identity evidence. |

## Migration, release and rollback

1. Export and retain independent backups of the PostgreSQL and Redis stores. Record their environment, revision and restore procedure.
2. Apply `node scripts/gv-db.mjs migrate` with `GV_MIGRATION_DATABASE_URL`, then apply the runtime privileges in `db/runtime-grants.sql`. Run `node --experimental-strip-types scripts/gv-db.mjs seed-content` twice and review counts. The seed leaves existing slugs and tombstones intact. The first production run requires approval.
3. Keep `GV_CONTENT_LIVE=false` until the migrated baseline is compared against the live website. Enable it only on the intended environment. Keep the Redis newsroom and comments in Redis. Existing article and comment migrations are idempotent, preserving original identifiers and newsroom tombstones.
4. Verify hydration, responsive pages, Djoum’s outbound direction, missing timetable state, account permissions, acceptance of media, refusal for out-of-scope documents, legacy news and moderation. Verify the actual effective sender before asking for a production cutover.
5. After a separate authorized newsroom cutover, set `NEWS_LEGACY_CUTOVER=true` and retire the legacy token. Retain migration reconciliation evidence.
6. Roll back the application to the approved previously built version only after checking that it respects already-published withdrawals. Retain the current databases and immutable audit. If the older version could resurrect a withdrawal, use a maintenance response or an approved patched rollback with the current publication projection. Restore backups only with an explicit data decision and reconcile audit, migration tombstones and edits after the backup point.
