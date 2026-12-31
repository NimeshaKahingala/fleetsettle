import type { CustomerResponse, DriverResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { Building2, ChevronRight, Plus, UserRound } from "lucide-react";
import { useEffect, useRef, useState, type Ref } from "react";
import { QueryStateFailure } from "../../components/QueryState.js";
import { ActionSheet } from "../../design/primitives/ActionSheet.js";
import { Badge } from "../../design/primitives/Badge.js";
import { Card } from "../../design/primitives/Card.js";
import { EntityAvatar } from "../../design/primitives/EntityAvatar.js";
import { usePane } from "../../design/primitives/ListDetail.js";
import { Screen } from "../../design/primitives/Screen.js";
import { Section } from "../../design/primitives/Section.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { cn } from "../../lib/cn.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { CreateCustomerForm } from "./CreateCustomerForm.js";
import { CreateDriverForm } from "./CreateDriverForm.js";

export interface SelectedPerson {
  kind: "driver" | "customer";
  id: string;
}

export interface PeopleListScreenProps {
  /** Whose detail the URL names; `null` or absent when it names nobody. */
  selected?: SelectedPerson | null;
  onSelectDriver: (driver: DriverResponse) => void;
  onSelectCustomer: (customer: CustomerResponse) => void;
}

function customerTypeLabel(type: CustomerResponse["customerType"]): string {
  return type === "person" ? "Person" : "Organisation";
}

interface PersonRowProps {
  avatar: React.ReactNode;
  name: string;
  kindLabel: string;
  mobile?: string | null;
  selected: boolean;
  /** Attached to the selected row only. */
  selectedRef: Ref<HTMLButtonElement>;
  onSelect: () => void;
}

function PersonRow({
  avatar,
  name,
  kindLabel,
  mobile,
  selected,
  selectedRef,
  onSelect,
}: PersonRowProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? "true" : undefined}
      ref={selected ? selectedRef : undefined}
      className="w-full text-left"
    >
      <Card
        className={cn(
          "flex items-center justify-between gap-4",
          // The edge marker, not the wash, is what carries it without colour (M-46).
          selected &&
            "relative bg-brand-wash before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-brand-ink",
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          {avatar}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-title text-ink-primary">{name}</p>
              <Badge variant="neutral">{kindLabel}</Badge>
            </div>
            {mobile !== undefined && mobile !== null ? (
              // `ink-muted` is under 4.5:1 on the wash.
              <p
                className={cn(
                  "truncate text-body-sm",
                  selected ? "text-ink-secondary" : "text-ink-muted",
                )}
              >
                {mobile}
              </p>
            ) : null}
          </div>
        </div>
        <ChevronRight
          className={cn("size-4 shrink-0", selected ? "text-ink-secondary" : "text-ink-muted")}
          aria-hidden
        />
      </Card>
    </button>
  );
}

/** §3.1's People tab: drivers and customers. A driver's own page (the two-balance screen) is F-6.x's territory, not built here. */
export function PeopleListScreen({
  selected = null,
  onSelectDriver,
  onSelectCustomer,
}: PeopleListScreenProps) {
  const api = useApi();
  // Beside a detail the list has its own scroll region, and collapsing it to
  // three rows could hide the very person whose detail is open.
  const inPane = usePane() === "list";
  const isSelected = (kind: SelectedPerson["kind"], id: string) =>
    selected !== null && selected.kind === kind && selected.id === id;
  const [addOpen, setAddOpen] = useState(false);
  const [addDriverOpen, setAddDriverOpen] = useState(false);
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);

  // Beside a detail this screen outlives a route change (Back in the browser),
  // which used to close its sheets by unmounting them.
  const selectedKind = selected?.kind;
  const selectedId = selected?.id;
  useEffect(() => {
    setAddOpen(false);
    setAddDriverOpen(false);
    setAddCustomerOpen(false);
  }, [selectedKind, selectedId]);

  const driversQuery = useQuery({
    queryKey: ["drivers"],
    queryFn: () => api.get<DriverResponse[]>("/api/driver"),
  });
  const customersQuery = useQuery({
    queryKey: ["customers"],
    queryFn: () => api.get<CustomerResponse[]>("/api/customer"),
  });
  // GAP-101: a failed list must not read as "you have no drivers" — `?? []`
  // on its own can't tell "empty" from "the read failed" apart.
  const driversState = useQueryState(driversQuery);
  const customersState = useQueryState(customersQuery);
  const drivers = driversQuery.data;
  const customers = customersQuery.data;

  // Opened from a link, the person may be further down than the pane shows.
  // Not before both lists have settled: they load separately, and drivers
  // arriving second would push a customer's row back out of view.
  const selectedRow = useRef<HTMLButtonElement>(null);
  const settled = [driversState, customersState].every(
    ({ kind }) => kind === "ready" || kind === "error",
  );
  useEffect(() => {
    if (inPane && settled) selectedRow.current?.scrollIntoView({ block: "nearest" });
  }, [inPane, settled, selectedKind, selectedId]);

  return (
    <Screen title="People" action={{ label: "Add", icon: Plus, onClick: () => setAddOpen(true) }}>
      <div className="flex flex-col gap-6">
        {driversState.kind === "error" ? (
          <QueryStateFailure error={driversState.error} retry={driversState.retry} of="drivers" />
        ) : driversState.kind !== "ready" ? (
          <p className="text-body-sm text-ink-muted">Loading…</p>
        ) : (
          <Section
            title="Drivers"
            count={drivers?.length ?? 0}
            forceExpanded={inPane}
            items={(drivers ?? []).map((driver) => (
              <PersonRow
                key={driver.id}
                avatar={<EntityAvatar kind="driver" name={driver.name} />}
                name={driver.name}
                kindLabel="Driver"
                mobile={driver.mobile}
                selected={isSelected("driver", driver.id)}
                selectedRef={selectedRow}
                onSelect={() => onSelectDriver(driver)}
              />
            ))}
          />
        )}
        {customersState.kind === "error" ? (
          <QueryStateFailure
            error={customersState.error}
            retry={customersState.retry}
            of="customers"
          />
        ) : customersState.kind !== "ready" ? (
          <p className="text-body-sm text-ink-muted">Loading…</p>
        ) : (
          <Section
            title="Customers"
            count={customers?.length ?? 0}
            forceExpanded={inPane}
            items={(customers ?? []).map((customer) => (
              <PersonRow
                key={customer.id}
                avatar={
                  <EntityAvatar
                    kind="customer"
                    customerType={customer.customerType}
                    name={customer.name}
                  />
                }
                name={customer.name}
                kindLabel={customerTypeLabel(customer.customerType)}
                selected={isSelected("customer", customer.id)}
                selectedRef={selectedRow}
                onSelect={() => onSelectCustomer(customer)}
              />
            ))}
          />
        )}
      </div>

      <ActionSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add"
        actions={[
          {
            key: "driver",
            label: "Add a driver",
            icon: UserRound,
            onSelect: () => setAddDriverOpen(true),
          },
          {
            key: "customer",
            label: "Add a customer",
            icon: Building2,
            onSelect: () => setAddCustomerOpen(true),
          },
        ]}
      />

      <Sheet
        onOldFigures="typed-only"
        open={addDriverOpen}
        onOpenChange={setAddDriverOpen}
        title="Add a driver"
      >
        <CreateDriverForm onCreated={() => setAddDriverOpen(false)} />
      </Sheet>
      <Sheet
        onOldFigures="typed-only"
        open={addCustomerOpen}
        onOpenChange={setAddCustomerOpen}
        title="Add a customer"
      >
        <CreateCustomerForm onCreated={() => setAddCustomerOpen(false)} />
      </Sheet>
    </Screen>
  );
}
