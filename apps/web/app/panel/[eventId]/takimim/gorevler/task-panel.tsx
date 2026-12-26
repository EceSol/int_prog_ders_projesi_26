'use client';

import { taskInputSchema, TASK_STATUSES, taskStatusSchema, WORKSPACE_LIMITS } from '@gamejam/shared';
import { useState } from 'react';
import { ActionForm } from '@/components/action-form';
import { SaveForm } from '@/components/save-form';
import { buttonClass, Field, Select, TextArea, textLink } from '@/components/ui';
import { api } from '@/lib/api';
import type { Task, TaskBoard, TaskStatus } from '@/lib/workspace';

const labels: Record<TaskStatus, string> = { todo: 'Yapılacak', doing: 'Yapılıyor', done: 'Bitti' };
const statuses = TASK_STATUSES.map((value) => ({ value, label: labels[value] }));

function TaskForm({ path, members, task }: { path: string; members: TaskBoard['members']; task?: Task }) {
  const [revision, setRevision] = useState(0);
  return (
    <SaveForm
      schema={taskInputSchema}
      send={(body) => api(path, { method: task ? 'PATCH' : 'POST', body })}
      resetKey={task ? `${task.updatedAt}-${task.assigneeId}` : String(revision)}
      onSaved={() => {
        if (!task) setRevision((value) => value + 1);
      }}
      submitLabel={task ? 'Kaydet' : 'Görevi ekle'}
    >
      {(fields) => (
        <>
          <Field
            name="title"
            label="Görev başlığı"
            required
            maxLength={WORKSPACE_LIMITS.title}
            defaultValue={task?.title}
            error={fields.title}
          />
          <TextArea
            name="description"
            label="Açıklama"
            rows={3}
            maxLength={WORKSPACE_LIMITS.taskDescription}
            defaultValue={task?.description}
            error={fields.description}
          />
          <Select
            name="assigneeId"
            label="Atanan kişi"
            placeholder="Atanmamış"
            options={members.map(({ id, name }) => ({ value: id, label: name }))}
            defaultValue={task?.assigneeId ?? ''}
            error={fields.assigneeId}
          />
          {!task && (
            <Select
              name="status"
              label="Durum"
              options={statuses}
              defaultValue="todo"
              error={fields.status}
            />
          )}
        </>
      )}
    </SaveForm>
  );
}

export function TaskPanel({ base, board, readOnly }: { base: string; board: TaskBoard; readOnly: boolean }) {
  return (
    <>
      {!readOnly && (
        <details className="max-w-xl rounded-control border border-line bg-surface p-4">
          <summary className={`${buttonClass('primary')} list-none`}>Görev ekle</summary>
          <div className="mt-4">
            <TaskForm path={base} members={board.members} />
          </div>
        </details>
      )}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
        {TASK_STATUSES.map((status) => {
          const tasks = board.items.filter((task) => task.status === status);
          return (
            <section key={status} aria-labelledby={`durum-${status}`} className="grid min-w-0 gap-3">
              <h2 id={`durum-${status}`} className="text-xl font-bold">
                {labels[status]}
              </h2>
              {tasks.length === 0 && <p className="text-ink-soft">Görev yok.</p>}
              <ul className="grid gap-3">
                {tasks.map((task) => {
                  const path = `${base}/${task.id}`;
                  return (
                    <li
                      key={task.id}
                      className="grid min-w-0 gap-3 rounded-control border border-line bg-surface p-4"
                    >
                      <h3 className="font-bold wrap-anywhere">{task.title}</h3>
                      {task.description && (
                        <p className="whitespace-pre-wrap wrap-anywhere">{task.description}</p>
                      )}
                      <p className="text-ink-soft wrap-anywhere">
                        {board.members.find(({ id }) => id === task.assigneeId)?.name ?? 'Atanmamış'}
                      </p>
                      {!readOnly && (
                        <>
                          <SaveForm
                            schema={taskStatusSchema}
                            send={(body) => api(path, { method: 'PATCH', body })}
                            resetKey={task.status}
                            submitLabel="Durumu güncelle"
                          >
                            {(fields) => (
                              <Select
                                name="status"
                                label="Durum"
                                options={statuses}
                                defaultValue={task.status}
                                error={fields.status}
                              />
                            )}
                          </SaveForm>
                          <details>
                            <summary className={textLink}>Görevi düzenle</summary>
                            <div className="mt-3 grid gap-4">
                              <TaskForm path={path} task={task} members={board.members} />
                              <ActionForm
                                label="Görevi sil"
                                variant="danger"
                                request={() => ({
                                  path,
                                  method: 'DELETE',
                                  confirm: 'Bu görev silinsin mi?',
                                })}
                              />
                            </div>
                          </details>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
