CREATE OR REPLACE FUNCTION public.hv_public_published_homes()
 RETURNS TABLE(id uuid, title text, listing_currency text, booking_mode text, listing_data jsonb, company_name text, source_property_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select
   l.id,
   l.title,
   l.listing_currency,
   l.booking_mode,
   (
     (l.listing_data
       #- '{location,street_address}'
       #- '{location,address}'
       #- '{location,latitude}'
       #- '{location,longitude}')
     || jsonb_build_object(
       'host_profile', jsonb_strip_nulls(jsonb_build_object('full_name', hp.full_name)),
       'property_record', jsonb_strip_nulls(jsonb_build_object(
         'bedrooms', pd.bedrooms,
         'bathrooms', pd.bathrooms,
         'area_sqm', pd.area_sqm,
         'floor_number', pd.floor_number,
         'description', nullif(pd.description,'')
       )),
       'host_company', c.name
     )
   ) as listing_data,
   c.name,
   l.source_property_id
 from public.marketplace_listings l
 left join public.companies c on c.id=l.company_id
 left join public.profiles hp on hp.id=l.host_user_id and hp.is_active=true
 left join public.property_details pd on pd.property_id=l.source_property_id
 where l.publication_status='published'
 order by l.created_at desc
$function$
;
