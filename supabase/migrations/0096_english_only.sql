-- English only on screen until the language upgrade (decided 25 Nov 2026). Telugu, Hindi and the other
-- Indian languages are not mentioned anywhere until they are perfect (TODO: "Telugu and Hindi are not
-- mentioned until they are perfect", linked to the language-upgrade items). The apps offer and speak
-- English only (packages/api assistantLanguages.ts, OFFERED_LANGUAGES); search still understands
-- everyday local words for items without saying so. Here: the AI features' descriptions in the
-- Business Console > AI features no longer promise other languages. Only these texts change; the
-- words stay replaceable when the language upgrade brings them back.

update public.ai_features
   set purpose = 'Reads a typed, pasted or photographed shopping list and suggests matching items. The customer chooses what goes in the cart.'
 where key = 'list_to_cart';

update public.ai_features
   set purpose = replace(purpose, 'Turns a typed request in any of the apps'' languages (', 'Turns a typed request (')
 where key = 'smart_search';

update public.ai_features
   set purpose = replace(purpose, 'English and Indian languages; app, website and B2B ordering.', 'In the app, on the website and in B2B ordering.')
 where key = 'voice_order';

update public.ai_features
   set purpose = 'Translates a customer''s message into English for the agent, who sees both. Replies are written in English.',
       success_measure = 'Share of translations the agent finds clear enough to answer.',
       fallback = 'The agent asks the customer, or a colleague, what the message means.'
 where key = 'support_translate';

update public.ai_features
   set purpose = replace(purpose, '(English, also mixed Hindi or Telugu with English)', '(English)')
 where key = 'admin_assistant';

update public.ai_features
   set purpose = replace(purpose, ' in English and the apps'' languages', ' in English')
 where key in ('packer_assistant', 'rider_assistant');

update public.ai_features
   set purpose = replace(purpose, 'gives a call or message script in the customer''s language', 'gives a call or message script')
 where key = 'rider_assistant';
