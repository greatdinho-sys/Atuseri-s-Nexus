-- ATUSERI'S NEXUS: secure administrator order decisions

begin;

create or replace function public.admin_decide_client_order(
    p_order_id uuid,
    p_decision text,
    p_comments text default null,
    p_approved_total numeric default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    v_order public.client_orders%rowtype;
    v_previous_total numeric;
    v_new_status text;
    v_admin_id uuid;
begin
    v_admin_id := auth.uid();

    -- Only the authorised administrator may decide orders.
    if v_admin_id is distinct from
       '989014d1-a958-4915-8652-d1637626e50a'::uuid then
        raise exception 'Unauthorised: administrator access required';
    end if;

    if p_order_id is null then
        raise exception 'Order ID is required';
    end if;

    if p_decision is null
       or p_decision not in ('Approved', 'Rejected', 'Changes Requested') then
        raise exception 'Invalid order decision';
    end if;

    -- Lock the order to prevent concurrent decisions.
    select *
    into v_order
    from public.client_orders
    where id = p_order_id
    for update;

    if not found then
        raise exception 'Order not found';
    end if;

    if v_order.status not in (
        'Pending Approval',
        'Under Review',
        'Changes Requested'
    ) then
        raise exception 'This order cannot be reviewed in its current status';
    end if;

    v_previous_total := coalesce(
        v_order.approved_total,
        v_order.original_total
    );

    if p_decision = 'Approved' then
        if p_approved_total is null or p_approved_total <= 0 then
            raise exception 'A valid approved amount greater than zero is required';
        end if;

        v_new_status := 'Awaiting Payment';

    elsif p_decision = 'Rejected' then
        if nullif(trim(coalesce(p_comments, '')), '') is null then
            raise exception 'Please provide a reason for rejecting this order';
        end if;

        v_new_status := 'Rejected';

    else
        if nullif(trim(coalesce(p_comments, '')), '') is null then
            raise exception 'Please explain what changes are required';
        end if;

        v_new_status := 'Changes Requested';
    end if;

    -- Update the order.
    update public.client_orders
    set
        status = v_new_status,
        approved_total = case
            when p_decision = 'Approved' then p_approved_total
            else approved_total
        end,
        approved_at = case
            when p_decision = 'Approved' then now()
            else approved_at
        end,
        rejected_at = case
            when p_decision = 'Rejected' then now()
            else null
        end,
        admin_notes = coalesce(
            nullif(trim(p_comments), ''),
            admin_notes
        ),
        updated_at = now()
    where id = p_order_id;

    -- Record the administrator's decision.
    insert into public.order_approvals (
        order_id,
        decision,
        admin_id,
        comments,
        previous_total,
        approved_total
    )
    values (
        p_order_id,
        p_decision,
        v_admin_id,
        nullif(trim(p_comments), ''),
        v_previous_total,
        case
            when p_decision = 'Approved' then p_approved_total
            else null
        end
    );

    return jsonb_build_object(
        'success', true,
        'order_id', p_order_id,
        'order_number', v_order.order_number,
        'decision', p_decision,
        'status', v_new_status,
        'approved_total', case
            when p_decision = 'Approved' then p_approved_total
            else v_order.approved_total
        end
    );
end;
$$;

revoke all on function public.admin_decide_client_order(uuid, text, text, numeric)
from public, anon;

grant execute on function public.admin_decide_client_order(uuid, text, text, numeric)
to authenticated;

commit;

