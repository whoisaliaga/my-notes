# Research Workspace documentation (RW-00.0)

Documentación de auditoría, evolución arquitectónica y planificación del Research Workspace.

| Documento | Contenido |
| --- | --- |
| [PRODUCT_VISION.md](PRODUCT_VISION.md) | Visión, principio de producto, usuarios, alcance y glosario. |
| [CURRENT_STATE_AUDIT.md](CURRENT_STATE_AUDIT.md) | Estado real del repositorio, stack, matriz PASS/PARTIAL/FAIL/NOT IMPLEMENTED/NOT VERIFIED, discrepancias y deuda técnica. |
| [GAP_ANALYSIS.md](GAP_ANALYSIS.md) | Brechas concretas con severidad, impacto y fase que las resuelve. |
| [TARGET_ARCHITECTURE.md](TARGET_ARCHITECTURE.md) | Arquitectura objetivo y módulos 7.1–7.10, contratos y modelo de entidades. |
| [STORAGE_ARCHITECTURE.md](STORAGE_ARCHITECTURE.md) | Alternativas de persistencia, comparación, recomendación híbrida, identidad, integridad, migración y rollback. |
| [FILE_MANAGEMENT_DESIGN.md](FILE_MANAGEMENT_DESIGN.md) | Explorador de archivos/carpetas, formatos, operaciones, Tauri fs/watcher y controles de seguridad. |
| [PDF_ENGINE_DESIGN.md](PDF_ENGINE_DESIGN.md) | Visor/anotador PDF con PDF.js en fases PDF-01..PDF-04. |
| [ACADEMIC_REFERENCE_DESIGN.md](ACADEMIC_REFERENCE_DESIGN.md) | Referencias, BibTeX/RIS, DOI/Crossref, IEEE/APA 7, citas y bibliografía. |
| [GOOGLE_DRIVE_INTEGRATION.md](GOOGLE_DRIVE_INTEGRATION.md) | OAuth 2.0 + PKCE en desktop, scopes, Drive API v3, changes, resumable uploads, conflictos. |
| [SYNC_ARCHITECTURE.md](SYNC_ARCHITECTURE.md) | Interfaces de proveedores, coordinador, cola, coexistencia GitHub/Google Drive y conflictos. |
| [PLATFORM_COMPATIBILITY.md](PLATFORM_COMPATIBILITY.md) | Matriz de capacidades Web/Linux/Windows/macOS/Android/iOS y adaptadores. |
| [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md) | Threat model, límites de confianza, mitigaciones y pruebas de seguridad. |
| [TESTING_STRATEGY.md](TESTING_STRATEGY.md) | Estrategia de pruebas, escenarios de falla, benchmarks y gates de calidad. |
| [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md) | Fases RW-00 a RW-11 con alcance, tareas, entregables, criterios, riesgos, rollback y DoD. |
| [RISK_REGISTER.md](RISK_REGISTER.md) | Registro de riesgos con probabilidad, impacto, severidad y mitigaciones. |
| [RW_00_REPORT.md](RW_00_REPORT.md) | Informe final de RW-00.0 (secciones A–J). |
| [ARCHITECTURE_DECISION_REGISTER.md](ARCHITECTURE_DECISION_REGISTER.md) | Registro de decisiones arquitectónicas D-01..D-09 (RW-01.0), estado y ADR relacionado. |
| [RW_01_BASELINE_REPORT.md](RW_01_BASELINE_REPORT.md) | Verificación de estado del repo, toolchain, typecheck/tests/build/cargo check y validación de entregables de RW-00.0. |
| [RW_01_EXECUTION_PLAN.md](RW_01_EXECUTION_PLAN.md) | Plan de RW-01 descompuesto en RW-01.0 a RW-01.4 con alcance, pruebas, entregables, riesgos y DoD. |
| [RW_01_GIT_STRATEGY.md](RW_01_GIT_STRATEGY.md) | Rama propuesta `feat/research-workspace-rw01` y secuencia de commits atómicos. |
| [EDITOR_PENDING_CHANGES_REVIEW.md](EDITOR_PENDING_CHANGES_REVIEW.md) | Revisión de los cambios preexistentes de Option 3.1–3.3 (slash menu, bubble menu, tabla) y criterios de consolidación. |
| [RW_01_0_REPORT.md](RW_01_0_REPORT.md) | Informe final de RW-01.0 (secciones A–L). |
| [RW_01_1_REPORT.md](RW_01_1_REPORT.md) | Informe final de RW-01.1 (secciones A–N): consolidación del editor, E-01..E-05, commits, verificaciones y estado remoto. |
| [EDITOR_CONSOLIDATION_REPORT.md](EDITOR_CONSOLIDATION_REPORT.md) | Consolidación de Option 3.1–3.3 y resolución detallada de E-01..E-05. |
| [EDITOR_REGRESSION_MATRIX.md](EDITOR_REGRESSION_MATRIX.md) | Matriz de regresión por capacidad del editor y evidencias de tests. |

## ADRs (estado ACCEPTED, aprobados 2027-01-02)

| ADR | Decisión |
| --- | --- |
| [ADR-0001](adr/ADR-0001-canonical-persistence-model.md) | Modelo de persistencia canónica. |
| [ADR-0002](adr/ADR-0002-vault-design.md) | Diseño del vault. |
| [ADR-0003](adr/ADR-0003-document-identity.md) | Identidad de documentos. |
| [ADR-0004](adr/ADR-0004-pdf-annotations-storage.md) | Almacenamiento de anotaciones PDF. |
| [ADR-0005](adr/ADR-0005-sync-architecture.md) | Arquitectura de sincronización. |
| [ADR-0006](adr/ADR-0006-google-drive-oauth.md) | Integración OAuth con Google Drive. |
| [ADR-0007](adr/ADR-0007-github-google-drive-coexistence.md) | Coexistencia entre GitHub y Google Drive. |
| [ADR-0008](adr/ADR-0008-web-desktop-compatibility.md) | Compatibilidad entre web y desktop. |

Los documentos previos del proyecto (`docs/PRD.md`, `docs/architecture.md`,
`docs/data-model.md`, `docs/sync-strategy.md`, `docs/plan-options-1-4.md`, `docs/backlog.md`)
siguen siendo la referencia histórica del MVP y se citan desde estos documentos.
