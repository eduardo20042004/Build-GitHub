# Build-GitHub

App Android (Java + WebView) para gerir e compilar projetos Android através do GitHub Actions.
O telefone é apenas a interface; a compilação corre em runners do GitHub.

## Estado real (v0.1.0)

Implementado e funcional:

- App nativa Android, `minSdk 29`, tema escuro `#09090B` com destaque laranja `#F97316`.
- Ícone adaptativo com martelo (vetor, sem PNGs).
- Interface WebView com 5 secções: Início, Projetos, Builds, Diagnóstico, Definições.
- Login com Personal Access Token fine-grained, guardado cifrado no Android Keystore
  (`EncryptedSharedPreferences`, AES256-SIV/GCM) — nunca em texto simples.
- Deteção real de projetos Android nos repositórios autorizados, via API de contents
  (`settings.gradle[.kts]`, `gradlew`, `pubspec.yaml` + `android/`), com limite de concorrência
  para não queimar o rate limit.
- Pesquisa, filtros por framework/visibilidade/wrapper.
- Listagem real de execuções de workflow (`/actions/runs`) com estado e duração.
- Diagnóstico determinístico: presença de wrapper por projeto, conta, rate limit, engine.
- Workflow `android-ci.yml` que compila o APK debug em GitHub Actions.

Ainda **não** implementado (e por isso assinalado na UI, sem botões falsos):

- Importação de ZIP via SAF + upload por Git Database API.
- Repositório `build-github-engine` com `bootstrap.yml`, `publish-images.yml`,
  `build-project.yml`, `validate-engine.yml`, `maintenance.yml`.
- Compilação de *outros* projetos do utilizador (só compila a própria app).
- Download de artefactos dentro da app (abre a execução no GitHub).
- GitHub App + Device Flow (exige registo manual do proprietário).
- Release assinada (exige keystore + secrets).

## Build local

```bash
gradle :app:assembleDebug          # usa o wrapper gerado pelo setup-gradle na CI
```

APK: `app/build/outputs/apk/debug/app-debug.apk`

## Release assinada (passos manuais)

1. Gerar keystore e guardar 4 secrets no repositório:
   `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.
2. O workflow de release (a criar) usa esses secrets — a keystore nunca entra no repo.
3. Sem estes secrets não existe APK release assinado; o APK da CI é **debug**.
