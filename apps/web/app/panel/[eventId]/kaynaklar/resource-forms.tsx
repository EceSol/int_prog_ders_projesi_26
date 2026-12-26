'use client';

import {
  inventoryResourceSchema,
  mealSchema,
  RESOURCE_KINDS,
  resourceAllocationSchema,
} from '@gamejam/shared';
import { ActionForm } from '@/components/action-form';
import { DateTimeField, NumberField } from '@/components/form-parts';
import { Field, Select, TextArea } from '@/components/ui';
import {
  type Allocation,
  type InventoryResource,
  type Meal,
  type NamedOption,
  resourceKindLabels,
  selectOptions,
} from '@/lib/resources';
import { ResourceForm } from '../resource-form';

export function InventoryForm({
  base,
  item,
  allocated,
}: {
  base: string;
  item?: InventoryResource;
  allocated?: boolean;
}) {
  return (
    <ResourceForm
      schema={inventoryResourceSchema}
      path={base + '/resources' + (item ? '/' + item.id : '')}
      label={item ? 'Kaynağı düzenle' : 'Kaynak ekle'}
      edit={Boolean(item)}
      deleteLabel={item && !allocated ? 'Kaynağı sil' : undefined}
    >
      {(fields) => (
        <>
          <Field name="name" label="Kaynak adı" defaultValue={item?.name} error={fields.name} />
          <Select
            name="kind"
            label="Kaynak türü"
            options={RESOURCE_KINDS.map((value) => ({ value, label: resourceKindLabels[value] }))}
            defaultValue={item?.kind ?? 'equipment'}
            error={fields.kind}
          />
          <NumberField name="quantity" label="Adet" value={item?.quantity ?? 1} error={fields.quantity} />
          <TextArea name="note" label="Not" rows={3} defaultValue={item?.note} error={fields.note} />
        </>
      )}
    </ResourceForm>
  );
}

export function AllocationForm({
  base,
  item,
  inventory,
  teams,
}: {
  base: string;
  item?: Allocation;
  inventory: NamedOption[];
  teams: NamedOption[];
}) {
  const path = base + '/resource-allocations' + (item ? '/' + item.id : '');
  return (
    <ResourceForm
      schema={resourceAllocationSchema}
      path={path}
      label={item ? 'Tahsis düzenle' : 'Takıma kaynak ayır'}
      edit={Boolean(item)}
      actions={
        item && (
          <ActionForm
            label="İadeyi kaydet"
            request={() => ({
              path: path + '/return',
              method: 'POST',
              confirm: 'Tahsis iade edildi olarak işaretlensin mi?',
            })}
          />
        )
      }
    >
      {(fields) => (
        <>
          <Select
            name="resourceId"
            label="Kaynak"
            options={selectOptions(inventory)}
            placeholder="Kaynak seç"
            defaultValue={item?.resourceId ?? ''}
            error={fields.resourceId}
          />
          <Select
            name="teamId"
            label="Takım"
            options={selectOptions(teams)}
            placeholder="Takım seç"
            defaultValue={item?.teamId ?? ''}
            error={fields.teamId}
          />
          <NumberField name="quantity" label="Adet" value={item?.quantity ?? 1} error={fields.quantity} />
          <TextArea name="note" label="Tahsis notu" rows={3} defaultValue={item?.note} error={fields.note} />
        </>
      )}
    </ResourceForm>
  );
}

export function MealForm({ base, meal, suggested }: { base: string; meal?: Meal; suggested: number }) {
  return (
    <ResourceForm
      schema={mealSchema}
      path={base + '/meals' + (meal ? '/' + meal.id : '')}
      label={meal ? 'Öğünü düzenle' : 'Öğün ekle'}
      edit={Boolean(meal)}
      deleteLabel={meal ? 'Öğünü sil' : undefined}
    >
      {(fields) => (
        <>
          <Field name="name" label="Öğün adı" defaultValue={meal?.name} error={fields.name} />
          <DateTimeField name="startsAt" label="Zaman" value={meal?.startsAt} error={fields.startsAt} />
          <NumberField
            name="headcount"
            label="Kişi sayısı"
            hint={`Aktif katılımcı sayısı: ${suggested}`}
            value={meal?.headcount ?? suggested}
            error={fields.headcount}
          />
          <TextArea name="menu" label="Menü" rows={3} defaultValue={meal?.menu} error={fields.menu} />
          <TextArea
            name="note"
            label="Organizasyon notu"
            rows={3}
            defaultValue={meal?.note}
            error={fields.note}
          />
        </>
      )}
    </ResourceForm>
  );
}
