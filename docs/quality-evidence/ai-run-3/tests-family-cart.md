# Test case draft: family-cart

> AI draft: needs review. A person accepts, edits or rejects it; nothing here is acted on as it stands.

Drafted by qwen2.5:3b (ollama 0.40.24). 33 cases for 12 criteria; 11 of 12 criteria fully covered. Kinds: 15 failure, 18 happy.

**For a person to write:** AC-8: no case checks PAYER_ONLY, no case checks BEING_ORDERED

## Coverage

| Criterion | Cases | Still missing |
|---|---|---|
| AC-1: Only a logged-in customer can create an invite; the first invite makes the household and the caller becomes the payer. | TC-01, TC-02, TC-03, TC-04 | - |
| AC-2: An invite code is stored only as a hash, works for the number of days set in Settings (default 7), and the payer can stop all invite links. | TC-05, TC-06, TC-07, TC-08 | - |
| AC-3: A person is in one family cart at a time; someone already in another family cart with other people or lines must leave it before joining (ALREADY_IN_HOUSEHOLD). | TC-09, TC-10 | - |
| AC-4: A family cart holds at most the number of people set in Settings (default 8); one more join is refused (HOUSEHOLD_FULL). | TC-11, TC-12 | - |
| AC-5: Members add a size with a quantity and a note of up to 140 characters; adding the same size again adds to their own line. | TC-13, TC-14, TC-15, TC-16 | - |
| AC-6: A list holds at most the number of items set in Settings (default 60); one more is refused (LIST_FULL). | TC-17, TC-18 | - |
| AC-7: Members change or remove only their own lines (NOT_YOURS otherwise); the payer can change any line. | TC-19, TC-20 | - |
| AC-8: Only the payer can move the list to their cart (PAYER_ONLY); while it is being ordered, members cannot change it (BEING_ORDERED) and see who is ordering. | TC-21, TC-22, TC-23, TC-32 | no case checks PAYER_ONLY, no case checks BEING_ORDERED |
| AC-9: When the payer's order is really placed (paid, cash on delivery or waiting for the shop, not while an online payment is open), the ordered lines leave the list and members see "Ordered by" the payer; sizes taken out before ordering come back to the list. | TC-24, TC-25, TC-26 | - |
| AC-10: Members see each other's first names only, never a phone number, address or full name; nobody outside the family sees the cart. | TC-27, TC-28 | - |
| AC-11: A member who leaves or is removed takes their lines with them; the payer must hand over paying before leaving unless alone, in which case the family cart ends. | TC-29, TC-30, TC-31 | - |
| AC-12: Deleting an account removes the person's place, lines and invite links; a payer's deletion ends the family cart. | TC-33 | - |

## Cases

### TC-01 Test Case 1: Successful Invite Creation by Logged-In Customer

Covers AC-1 (happy)

1. 1. Log in as a customer with valid credentials.
2. 2. Navigate to the invite creation page.
3. 3. Fill in the invite details and submit the form.

**Expected:** The invite is created successfully, and the customer is redirected to the household page.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-02 Test Case 2: Failed Invite Creation by Unlogged-In Customer

Covers AC-1 (failure)

1. 1. Attempt to navigate to the invite creation page without logging in.

**Expected:** The system redirects to the login page with an error message indicating that the user must be logged in to create an invite.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-03 Test Case 3: Failed Invite Creation by Logged-In Customer Without Valid Credentials

Covers AC-1 (failure)

1. 1. Log in as a customer with invalid credentials.
2. 2. Navigate to the invite creation page.
3. 3. Fill in the invite details and submit the form.

**Expected:** The system displays an error message indicating that the login credentials are invalid.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-04 Test Case 4: Failed Invite Creation by Logged-In Customer Without Household

Covers AC-1 (failure)

1. 1. Log in as a customer with valid credentials.
2. 2. Navigate to the invite creation page.
3. 3. Fill in the invite details and submit the form.

**Expected:** The system displays an error message indicating that the customer already has a household and cannot create another one.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-05 Test Invite Code Storage as Hash

Covers AC-2 (happy)

1. 1. Navigate to the settings page and set the invite link expiration to 10 days.
2. 2. Generate an invite code and store it.
3. 3. Verify the stored invite code is a hash.

**Expected:** The stored invite code is displayed as a hash.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-06 Test Invite Code Expiration

Covers AC-2 (happy)

1. 1. Generate an invite code and store it.
2. 2. Wait for 11 days.
3. 3. Attempt to use the invite code.

**Expected:** An error message indicating the invite code has expired is displayed.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-07 Test Invite Code Expiration After Setting

Covers AC-2 (happy)

1. 1. Navigate to the settings page and set the invite link expiration to 10 days.
2. 2. Generate an invite code and store it.
3. 3. Wait for 11 days.
4. 4. Attempt to use the invite code.

**Expected:** An error message indicating the invite code has expired is displayed.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-08 Test Payer Can Stop All Invite Links

Covers AC-2 (happy)

1. 1. Navigate to the settings page and set the invite link expiration to 10 days.
2. 2. Generate an invite code and store it.
3. 3. Use the invite code.
4. 4. Navigate to the settings page and set all invite links to inactive.
5. 5. Attempt to use the invite code.

**Expected:** An error message indicating the invite code has expired is displayed.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-09 Person joins a family cart after leaving another one

Covers AC-3 (happy)

1. {'action': 'Create two family carts, each with one person', 'expected': 'Two family carts, each with one person'}
2. {'action': 'Person A joins the first family cart', 'expected': 'Person A is in the first family cart'}
3. {'action': 'Person A leaves the first family cart and joins the second family cart', 'expected': 'Person A is in the second family cart'}
4. {'action': 'Person B joins the second family cart', 'expected': 'Person B is in the second family cart'}

**Expected:** Person A is in one family cart only, and Person B is in the second family cart

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-10 Person tries to join a family cart with someone already in it

Covers AC-3 (failure)

1. {'action': 'Create a family cart with one person', 'expected': 'One person in a family cart'}
2. {'action': 'Person A joins the family cart', 'expected': 'Person A is in the family cart'}
3. {'action': 'Person B joins the family cart', 'expected': 'Person B is in the family cart'}
4. {'action': 'Person A tries to join the family cart again', 'expected': 'Error code: ALREADY_IN_HOUSEHOLD'}

**Expected:** Error code: ALREADY_IN_HOUSEHOLD

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-11 Test case for adding one more person to a family cart

Covers AC-4 (happy)

1. Start a new shopping cart.
2. Add 8 people to the cart.
3. Attempt to add one more person to the cart.

**Expected:** The cart is successfully closed with an error message 'HOUSEHOLD_FULL'.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-12 Test case for adding people to a cart that is already full

Covers AC-4 (failure)

1. Start a new shopping cart.
2. Add 8 people to the cart.
3. Attempt to add one more person to the cart.

**Expected:** 'HOUSEHOLD_FULL'

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-13 Add a new size with a quantity and a note

Covers AC-5 (happy)

1. 1. Log in as a member.
2. 2. Navigate to the size management page.
3. 3. Click on the 'Add Size' button.
4. 4. Enter a size (e.g., 'XL').
5. 5. Enter a quantity (e.g., '2').
6. 6. Enter a note (e.g., 'Extra Large').
7. 7. Click the 'Save' button.

**Expected:** The size is successfully added to the member's list with the correct quantity and note.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-14 Add the same size again with a different note

Covers AC-5 (happy)

1. 1. Log in as a member.
2. 2. Navigate to the size management page.
3. 3. Click on the 'Add Size' button again.
4. 4. Enter the same size (e.g., 'XL').
5. 5. Enter a different quantity (e.g., '3').
6. 6. Enter a different note (e.g., 'Extra Large and Comfortable').
7. 7. Click the 'Save' button.

**Expected:** The size is successfully added to the member's list with the correct quantity and note, and the previous size is not duplicated.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-15 Attempt to add a size with a note longer than 140 characters

Covers AC-5 (failure)

1. 1. Log in as a member.
2. 2. Navigate to the size management page.
3. 3. Click on the 'Add Size' button.
4. 4. Enter a size (e.g., 'XL').
5. 5. Enter a quantity (e.g., '2').
6. 6. Enter a note with more than 140 characters (e.g., a random string of characters).
7. 7. Click the 'Save' button.

**Expected:** An error message indicating that the note is too long is displayed.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-16 Attempt to add a size with a quantity of zero

Covers AC-5 (failure)

1. 1. Log in as a member.
2. 2. Navigate to the size management page.
3. 3. Click on the 'Add Size' button.
4. 4. Enter a size (e.g., 'XL').
5. 5. Enter a quantity of zero (0).
6. 6. Enter a note (e.g., 'Extra Large').
7. 7. Click the 'Save' button.

**Expected:** An error message indicating that the quantity cannot be zero is displayed.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-17 Add one more item than the default limit

Covers AC-6 (happy)

1. {'action': 'Open the list application', 'result': 'List application is open'}
2. {'action': 'Add 61 items to the list', 'result': 'Items are successfully added'}

**Expected:** The list now contains 61 items, no error message is shown

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-18 Attempt to add one more item than the default limit

Covers AC-6 (failure)

1. {'action': 'Open the list application', 'result': 'List application is open'}
2. {'action': 'Add 61 items to the list', 'result': 'Items are being added'}
3. {'action': 'Wait for the process to complete', 'result': 'Process completes'}

**Expected:** An error message with error code LIST_FULL is shown

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-19 Member changes their own line

Covers AC-7 (happy)

1. {'action': 'User logs in as a member', 'result': 'User is logged in as a member'}
2. {'action': 'User selects a line they own to change', 'result': 'User sees the line they own to change'}
3. {'action': 'User makes changes to the line they own', 'result': 'User successfully makes changes to the line they own'}

**Expected:** User's changes are saved and the line they own is updated

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-20 Member tries to change another member's line

Covers AC-7 (failure)

1. {'action': 'User logs in as a member', 'result': 'User is logged in as a member'}
2. {'action': 'User selects a line belonging to another member to change', 'result': 'User sees the line belonging to another member to change'}
3. {'action': 'User attempts to make changes to the line', 'result': 'User is prevented from making changes to the line'}

**Expected:** An error code indicating the line is NOT_YOURS is displayed

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-21 Move list to cart by payer

Covers AC-8 (happy)

1. Go to the list page.
2. Click the 'Add to Cart' button.
3. Select the payer's account from the dropdown menu.
4. Click the 'Add to Cart' button again to confirm.

**Expected:** The list is successfully added to the payer's cart.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-22 Attempt to move list to cart by non-payer

Covers AC-8 (failure)

1. Go to the list page.
2. Click the 'Add to Cart' button.
3. Select a non-payer's account from the dropdown menu.
4. Click the 'Add to Cart' button again to confirm.

**Expected:** An error message indicating that only the payer can add the list to their cart.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-23 Move list to cart during ordering

Covers AC-8 (failure)

1. Go to the list page.
2. Click the 'Add to Cart' button.
3. Select the payer's account from the dropdown menu.
4. Click the 'Order Now' button to start the ordering process.

**Expected:** An error message indicating that the list cannot be added to the cart while the order is being processed.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-24 Order placement with paid status

Covers AC-9 (happy)

1. Log in as a member and navigate to the order page.
2. Select an item to order.
3. Choose 'Paid' as the payment method.
4. Complete the order process.
5. Verify the order status is 'Paid' on the order page.

**Expected:** {'order_status': 'Paid'}

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-25 Order placement with pending status

Covers AC-9 (happy)

1. Log in as a member and navigate to the order page.
2. Select an item to order.
3. Choose 'Waiting for the shop' as the order status.
4. Complete the order process.
5. Verify the order status is 'Waiting for the shop' on the order page.

**Expected:** {'order_status': 'Waiting for the shop'}

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-26 Order placement with open payment status

Covers AC-9 (failure)

1. Log in as a member and navigate to the order page.
2. Select an item to order.
3. Choose 'Online Payment' as the payment method.
4. Complete the order process.

**Expected:** {'error_code': 'ORDER_PAYMENT_IN_PROGRESS'}

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-27 Verify Members See Each Other's First Names Only

Covers AC-10 (happy)

1. {'action': 'Log in as a member and navigate to the member profile page.', 'result': "Display the member's first name and other personal information."}

**Expected:** The member's first name is displayed, and no phone number, address, or full name is shown.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-28 Verify Non-Members Do Not See Cart Information

Covers AC-10 (happy)

1. {'action': 'Log in as a non-member and navigate to the cart page.', 'result': "Display only the member's first name and no cart information."}

**Expected:** Only the member's first name is displayed, and no cart information is shown.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-29 Member leaves with their lines

Covers AC-11 (happy)

1. A member named Alice joins a line and pays for it.
2. Alice leaves the line.
3. The system confirms Alice's payment and the line is closed.

**Expected:** The line is closed and Alice's payment is confirmed.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-30 Member leaves with no lines, payer must hand over

Covers AC-11 (failure)

1. A member named Charlie joins a line and pays for it.
2. Charlie leaves the line alone.
3. The system does not allow Charlie to leave without paying.

**Expected:** Error 403: Forbidden - Charlie must hand over paying.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-31 Member leaves with no lines, family cart ends

Covers AC-11 (failure)

1. A member named Dave joins a line and pays for it.
2. Dave leaves the line alone.
3. The system does not allow Dave to leave without paying.

**Expected:** Error 403: Forbidden - Dave's family cart ends.

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-32 Attempt to move list to cart by non-payer

Covers AC-8 (failure)

1. {'action': 'As a user, I am on the list page', 'result': 'I see the list details'}
2. {'action': "I click on the 'Add to Cart' button", 'result': 'I am redirected to the cart page'}
3. {'action': 'I am logged in as a non-payer', 'result': 'I see my name in the user dropdown menu'}
4. {'action': 'I attempt to confirm the move to cart', 'result': "An error message appears saying 'Only the payer can move the list to their cart.'"}

**Expected:** An error message with code 'ERR_ONLY_PAYER_CAN_MOVE' appears

Review: [ ] Accept  [ ] Edit  [ ] Reject

### TC-33 Test Case 1: Deleting an account removes the person's place

Covers AC-12 (happy)

1. Log in as an admin user.
2. Navigate to the account management page.
3. Select the account of a person to be deleted.
4. Click the 'Delete' button.
5. Confirm the deletion.
6. Navigate to the account details page of the deleted person.

**Expected:** The person's place is no longer visible on the account details page.

Review: [ ] Accept  [ ] Edit  [ ] Reject

## Dropped by the checks

- AC-12: the model failed (HTTPError: HTTP Error 500: Internal Server Error); nothing drafted
- "Test Invite Code Expiration After Setting and Usage": nearly the same as "Test Invite Code Expiration After Setting"; dropped
- "Test Invite Code Expiration After Setting and Usage": nearly the same as "Test Invite Code Expiration After Setting"; dropped
- "Person leaves a family cart and joins another one": nearly the same as "Person joins a family cart after leaving another one"; dropped
- "Test case for adding one more person to a full cart": nearly the same as "Test case for adding one more person to a family cart"; dropped
- "Test case for adding people to a cart that is not full": nearly the same as "Test case for adding one more person to a family cart"; dropped
- "Payer changes any line": nearly the same as "Member changes their own line"; dropped
- "Payer tries to change a line they do not own": nearly the same as "Member tries to change another member's line"; dropped
- "Order placement with COD status": nearly the same as "Order placement with paid status"; dropped
- "Verify Non-Members Do Not See Personal Information": nearly the same as "Verify Members See Each Other's First Names Only"; dropped
- "Verify Non-Family Members Do Not See Personal Information": nearly the same as "Verify Members See Each Other's First Names Only"; dropped
- "Member leaves alone with no lines": nearly the same as "Member leaves with their lines"; dropped
- "Test Case 2: Deleting an account removes the person's lines": nearly the same as "Test Case 1: Deleting an account removes the person's place"; dropped
- "Test Case 3: Deleting an account removes the person's invite links": nearly the same as "Test Case 1: Deleting an account removes the person's place"; dropped
