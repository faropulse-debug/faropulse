-- RB-2: guardar el P&L de un mes es una sola operación
--
-- Reemplaza las filas del mes y anota en upload_events quién lo cargó. Si algo falla,
-- queda todo como estaba. El org_id sale del local. Solo la usa el servidor, después
-- de comprobar el rol. Idempotente.

CREATE OR REPLACE FUNCTION public.save_pnl(p_location_id uuid, p_periodo text, p_rows jsonb, p_actor uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_org      uuid;
  v_replaced integer;
  v_saved    integer;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'save_pnl: falta quién lo carga' USING ERRCODE = 'null_value_not_allowed';
  END IF;

  -- Con el local tomado, dos guardados del mismo mes van uno después del otro.
  SELECT org_id INTO v_org FROM locations WHERE id = p_location_id FOR NO KEY UPDATE;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'save_pnl: el local no existe o no tiene organización' USING ERRCODE = 'no_data_found';
  END IF;

  DELETE FROM financial_results WHERE location_id = p_location_id AND periodo = p_periodo;
  GET DIAGNOSTICS v_replaced = ROW_COUNT;

  INSERT INTO financial_results (org_id, location_id, periodo, categoria, concepto, monto)
  SELECT v_org, p_location_id, p_periodo, r.categoria, r.concepto, r.monto
    FROM jsonb_to_recordset(p_rows) AS r(categoria text, concepto text, monto numeric);
  GET DIAGNOSTICS v_saved = ROW_COUNT;
  IF v_saved = 0 THEN
    RAISE EXCEPTION 'save_pnl: no hay filas para guardar' USING ERRCODE = 'no_data_found';
  END IF;

  INSERT INTO upload_events (event_id, event_type, contract_id, org_id, location_id, actor_user_id, payload)
  VALUES (gen_random_uuid(), 'upload.committed', 'pnl', v_org, p_location_id, p_actor,
          jsonb_build_object('periodo', p_periodo, 'filas', v_saved, 'reemplazadas', v_replaced));

  RETURN v_saved;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_pnl(uuid, text, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_pnl(uuid, text, jsonb, uuid) TO service_role;

COMMENT ON FUNCTION public.save_pnl(uuid, text, jsonb, uuid) IS
  'Reemplaza el P&L de un mes y registra quién lo cargó, en una sola transacción. Solo servidor.';
