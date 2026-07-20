alter table public.employees
add column if not exists employee_code text;

create unique index if not exists employees_employee_code_unique
on public.employees (employee_code)
where employee_code is not null and employee_code <> '';
