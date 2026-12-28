export interface DropdownSelectOptionMeta {
  triggerMeta?: string;
  count?: number | string;
  title?: string;
}

export interface DropdownSelectA11yProps {
  id?: string;
  ariaLabelledBy?: string;
  listboxLabel?: string;
}

export interface DropdownSelectStateProps {
  active?: boolean;
  defaultOpen?: boolean;
  align?: "start" | "end";
}

export interface DropdownSelectClassProps {
  triggerClassName?: string;
  menuClassName?: string;
}
