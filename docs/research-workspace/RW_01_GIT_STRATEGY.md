# RW-01 Git Strategy — Rama de trabajo y commits atómicos

**Fase:** RW-01.0 (propuesta; no se creó ninguna rama ni commit en esta fase).

## 1. Estado verificado

- Rama actual: `main`
- HEAD: `6debc93b9ceffb331401051632867e7ef77cfd71`
- Ramas existentes (`git branch -a`): `feat/pkms`, `* main`, `remotes/origin/main`
- La rama propuesta `feat/research-workspace-rw01` **no existe** (no aparece en `git branch -a`).
- Working tree con cambios preexistentes sin commitear (Option 3.1–3.3) + `docs/research-workspace/`
  sin trackear.

## 2. Rama propuesta

**Nombre:** `feat/research-workspace-rw01`

**Creación (solo después de autorización explícita del propietario):**

```bash
git switch -c feat/research-workspace-rw01
```

- `git switch -c` preserva los cambios del working tree (no descarta nada) y no toca `main`.
- No hacer `git checkout .`, `git reset --hard`, `git clean` ni `git stash` (prohibido en esta fase y
  riesgoso para el trabajo sin commitear).
- Todas las verificaciones (`pnpm typecheck`, `pnpm test`, `pnpm build`) deben correr en la rama
  antes de cada commit.

## 3. Secuencia de commits atómicos propuesta

Orden pensado para que cada commit compile y mantenga la suite verde, separe documentación de
código y consolide Option 3.1–3.3 por funcionalidad.

| # | Commit (Conventional Commits) | Archivos principales | Pruebas que deben pasar | Depende de | Rollback |
| --- | --- | --- | --- | --- | --- |
| 1 | `docs(research-workspace): add RW-00 audit, architecture design and proposed ADRs` | `docs/research-workspace/**` de RW-00 (16 docs + 8 ADRs + 2 índices), con las correcciones de referencias de línea de RW-01.0 | Verificación de enlaces relativos (sin rotos); sin código | — | `git revert <sha>` |
| 2 | `docs(research-workspace): add RW-01.0 baseline, decisions and execution plan` | `ARCHITECTURE_DECISION_REGISTER.md`, `RW_01_BASELINE_REPORT.md`, `RW_01_EXECUTION_PLAN.md`, `RW_01_GIT_STRATEGY.md`, `EDITOR_PENDING_CHANGES_REVIEW.md`, `RW_01_0_REPORT.md`; ADRs actualizados con anexos (siguen PROPOSED salvo que el propietario autorice cambiarlos a ACCEPTED) | Ídem | 1 | `git revert <sha>` |
| 3 | `refactor(editor): share block mapping between toolbar and menus` | `src/editor/blockActions.ts` (nuevo), `src/editor/Toolbar.tsx` (importa `applyBlock`) | `pnpm typecheck`, `pnpm test` (360) | 1–2 | `git revert <sha>` |
| 4 | `feat(editor): slash command menu (Option 3.1)` | `src/editor/slashMenu.ts`, `src/editor/slashMenu.test.ts`, `src/editor/extensions.tsx` | `pnpm typecheck`, `pnpm test` (374: +14), `pnpm build` | 3 | `git revert <sha>` |
| 5 | `feat(editor): bubble formatting menu (Option 3.2)` | `src/editor/InlineMenus.tsx` (parte bubble), `src/editor/InlineMenus.test.tsx` (tests bubble), `src/editor/EditorPane.tsx` (monta bubble) | `pnpm typecheck`, `pnpm test` (378: +4), `pnpm build` | 3 | `git revert <sha>` |
| 6 | `feat(editor): table context toolbar (Option 3.3)` | `src/editor/InlineMenus.tsx` (agrega tabla), `src/editor/InlineMenus.test.tsx` (tests tabla), `src/editor/EditorPane.tsx` (monta TableToolbar) | `pnpm typecheck`, `pnpm test` (386: +8), `pnpm build` | 5 | `git revert <sha>` |
| 7 | `feat(editor): verify and add desktop clipboard image paste fallback (Option 3.5)` | Archivos de 3.5 (a definir en RW-01.2; puede requerir permisos Tauri acotados) | `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm desktop:build` + prueba manual en ventana Tauri Linux | 4–6 | `git revert <sha>` |
| 8 | `feat(editor): reading mode, typography settings and section numbering (Option 3.6-3.7)` | Settings, tipos, store, Toolbar/EditorPane, dialogos/controles y tests | `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm desktop:build` | 4–6 | `git revert <sha>` |
| 9 | `test: add Playwright and axe E2E baseline` | `package.json`, `pnpm-lock.yaml`, config Playwright, tests E2E/a11y | `pnpm typecheck`, `pnpm test`, `pnpm test:e2e` (si se agrega script), `pnpm build` | 4–8 | `git revert <sha>` (restaura lockfile) |
| 10 | `docs: update README, architecture ADR and ODD log; close RW-01` | `README.md`, `docs/architecture.md` (ADR-2 Tiptap v3), `odd/tasks/pkms.md`, `docs/research-workspace/RW_01_*` | Revisión manual + suite completa | 1–9 | `git revert <sha>` |

### 3.1 Variante mínima de 3.1–3.3

Si se prefiere no dividir `InlineMenus.tsx` (bubble y tabla) en dos commits, los pasos 5 y 6 se
fusionan en:

`feat(editor): bubble formatting menu and table toolbar (Option 3.2-3.3)` con
`InlineMenus.tsx`, `InlineMenus.test.tsx` y `EditorPane.tsx` completos (+12 tests).

La versión de 4 commits (3, 4, 5, 6) es la recomendada por atomicidad.

### 3.2 Reglas para todos los commits

1. Agregar archivos por ruta explícita (`git add src/editor/slashMenu.ts ...`), nunca
   `git add -A` ni `git add .` (evita mezclar `docs/` con código o archivos generados).
2. Antes de cada commit: `git status --short`, `git diff --cached --stat`, y verificar que no haya
   secretos ni archivos ignorados forzados.
3. Nunca commitear `.env*`, `out/`, `.next/`, `*.tsbuildinfo`, `node_modules/`.
4. Cada commit debe pasar `pnpm typecheck` y `pnpm test`; los commits de UI/frontend también
   `pnpm build`; los que tocan desktop/capabilities también `pnpm desktop:build` y prueba manual en
   Tauri Linux.
5. No hacer `push` sin decisión explícita del propietario. No mergear a `main` sin autorización.
   No reescribir historia de `main`.
6. Si un commit necesita corrección: hacer un commit de fixup adicional o `git revert`; no usar
   `reset --hard` sobre trabajo no verificado.

## 4. Checklist previo a iniciar RW-01.1 (cuando se autorice)

- [ ] Propietario aprueba decisiones §4 del `ARCHITECTURE_DECISION_REGISTER.md` (al menos 2: commitear
      Option 3.1–3.3; 3: ruta de vault si se prepara RW-02; 8: Playwright).
- [ ] Verificar `git branch -a` de nuevo (la rama no existe todavía).
- [ ] Crear rama `feat/research-workspace-rw01`.
- [ ] Commit 1 (docs RW-00) y commit 2 (docs RW-01.0).
- [ ] Revisar `git status` antes de tocar `src/editor/`.
- [ ] Ejecutar suite y corregir solo hallazgos justificados (E-01..E-05) con tests.
- [ ] Confirmar que `docs/research-workspace/` no quedó con archivos faltantes o nuevos sin intención.

## 5. Rollback global

- Todos los commits están en una rama nueva; `main` permanece en `6debc93` hasta autorización.
- Para abandonar la rama (solo con autorización explícita del propietario y después de preservar los
  cambios): `git switch main` y luego `git branch -D feat/research-workspace-rw01` (destructivo; no
  ejecutar sin autorización).
- El working tree original se preserva durante toda la fase porque los commits duplican contenido sin
  descartar cambios.
