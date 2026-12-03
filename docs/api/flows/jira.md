# Потік: AI-тріаж у Jira

Читай, коли змінюєш створення Jira-задач або промпт тріажу.

Тригер: нова група під час ingest при `projects.ai_jira_enabled`. Код: `JiraProcessor` (`src/jira/jira.processor.ts`), `AiService` (`src/jira/ai.service.ts`), `JiraService` (`src/jira/jira.service.ts`).

Процесор бере групу та її перший випадок. Claude генерує текст задачі, потім задача створюється в Jira-проєкті клієнта, а її ключ записується в групу.

```mermaid
sequenceDiagram
  participant I as IngestService
  participant Q as BullMQ jira-tasks
  participant P as JiraProcessor
  participant DB as Postgres
  participant AI as AiService (Anthropic)
  participant J as JiraService (Jira REST)
  I->>Q: add(create-jira-task, jobId jira-error-ID, 3 спроби, exp backoff 5 с)
  Q->>P: process({ errorId, projectId })
  P->>DB: errors WHERE id, project_id
  alt групи немає або jira_key вже є
    P-->>Q: return (нічого не робить)
  end
  P->>DB: projects (ai_jira_enabled?)
  P->>DB: перший error_occurrences за occurred_at
  P->>AI: generateJiraTask(error, occurrence)
  AI-->>P: { summary, description, … }
  P->>J: createIssue(project, task, errorId)
  Note over J: розшифровує jira_api_token (AES-256-GCM),<br/>POST /rest/api/3/issue
  J-->>P: jiraKey
  P->>DB: UPDATE errors SET jira_key, status = 'triaged'
```

## Нотатки

- Захист від дублів подвійний: `jobId: jira-error-<id>` при постановці в чергу і перевірка `jira_key` у процесорі. Тримати обидва.
- Помилка Anthropic або Jira кидає виняток — BullMQ повторює job до 3 разів.
- Процесор ставить `status = 'triaged'`, а `ERROR_STATUSES` (`src/common/error-status.util.ts`) знає лише `new`, `resolved` і `ignored`. Такі групи не потрапляють у фільтр за статусом. Це наявна поведінка, а не задум.
- Модель зашита в `ai.service.ts`. Без `ANTHROPIC_API_KEY` кожен job падає і йде на повтор.

## Пов'язане

- [ingest.md](ingest.md)
- Налаштування Jira — [../configuration.md](../configuration.md#налаштування-проєкту-у-бд)
