'use client';

import { organizerTaskSchema } from '@gamejam/shared';
import { DateTimeField } from '@/components/form-parts';
import { TaskStatusField } from '@/components/task-status-field';
import { Field, Select, TextArea } from '@/components/ui';
import { type NamedOption, type OrganizerTask, selectOptions } from '@/lib/resources';
import { ResourceForm } from '../resource-form';

export function OrganizerTaskForm({
  base,
  organizers,
  task,
}: {
  base: string;
  organizers: NamedOption[];
  task?: OrganizerTask;
}) {
  return (
    <ResourceForm
      schema={organizerTaskSchema}
      path={base + (task ? '/' + task.id : '')}
      label={task ? 'Görevi düzenle' : 'Görev ekle'}
      edit={Boolean(task)}
      deleteLabel={task ? 'Görevi sil' : undefined}
    >
      {(fields) => (
        <>
          <Field name="title" label="Görev başlığı" defaultValue={task?.title} error={fields.title} />
          <TextArea
            name="description"
            label="Açıklama"
            rows={3}
            defaultValue={task?.description}
            error={fields.description}
          />
          <Select
            name="assigneeRoleId"
            label="Atanan organizatör"
            options={selectOptions(organizers)}
            placeholder="Atanmamış"
            defaultValue={task?.assigneeRoleId ?? ''}
            error={fields.assigneeRoleId}
          />
          <DateTimeField name="dueAt" label="Son tarih" value={task?.dueAt} error={fields.dueAt} />
          <TaskStatusField status={task?.status} error={fields.status} />
        </>
      )}
    </ResourceForm>
  );
}
