-- Invited users signed in from the Accept link without ever choosing a password: they set one first.
-- (From now on the invite itself sets the flag.) Pending invitations and the test account invited on 17/12.
update public.profiles p set must_change_password = true
from auth.users u
where u.id = p.id and u.invited_at is not null
  and (u.last_sign_in_at is null or u.email = 'saduii@hotmail.com')
  and p.must_change_password = false;
