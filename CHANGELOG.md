# Changelog

All notable changes to `coolms/theme-admin` are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versioning is described in `CONTRIBUTING.md` -- read it before assuming what a
major number means here.

## Unreleased

- **A process step can be an action with a form of its own.** An action that declares its settings stands in the palette
  under its group, and its step shows them: a file and a folder are chosen with the usual pickers, the fields of a template
  are listed to be filled from the process, and each result may be saved under a name for the next steps. When a deploy
  refuses a step, the page names it with the reason, and the name opens the step.
- **In Chat, a message just sent stands in the list of conversations at once**: its words, and its conversation at the top.
  Until now the list kept what it said before, "No messages yet" for a first message, until the next one arrived.
- **A page that is gone since an update says so**: in a tab opened before it, a press on a file or on a page fetched on
  demand did nothing. It says that the page could not be opened and offers a reload, at the address asked for. Nothing
  reloads by itself, unsaved changes are asked about first, and with no connection nothing is said of an update.
- **The spreadsheet editor is fetched when a spreadsheet is opened**: the console's first load is 0.31 MB smaller. While a
  file is read or its editor fetched, the page says that the file is opened.
- **In Chat, Enter does what the place of the cursor asks for**: in a list it begins the next item and at an empty one
  ends the list, in a block of code it begins a new line, and anywhere else it sends. Whether the formatting bar is open
  changes nothing any more. Ctrl+Enter always sends, Shift+Enter always begins a new line.
- **Chat keeps whether the formatting bar is open**: the choice was often refused, and never read again at the next visit.
- **Where an editor opens, in a window or in the page, is remembered**: the choice was saved and never read again at the next
  visit.
- **Another person signing in gets a page of their own**: where someone was signed in before in the same tab, the console
  is loaded anew. Until now the date formats, the call and the mail settings of the person before stayed until a reload.
- **Ownership in File System says what it needs**: the names of people and groups are read in an elevated session only, and
  without one the window opened with two empty lists. It offers to elevate now, or says the server's refusal.
- **A calendar asks for its holidays only where the person may read them**, by the calendar's own answer; the tab of the
  holiday rules and the button that leads to it are shown to them alone. The tabs of the calendar's settings stand whole on a phone.
- **After an invitation the console says what became of its email.** Where the server keeps mail on its own machine, the
  window says so before anything is sent, and the notice afterwards is a warning; it was green, though the email reached
  nobody. Otherwise it is on its way: that it arrived is not known here. An address invited before is an offer to send a new
  invitation, no longer an error in red, and the main button makes it. A server that does not say where its mail goes is
  taken as one that sends it.
- **Whoever chooses the access of a group is told whom it includes**: File System (Permissions and Ownership) and the
  Media library (an image and a collection) show under the group what the server says of it. For the group that every
  account is in this is "Everyone who is signed in, including customers". Nothing is shown where the server says nothing.
- **The lists write this year's dates without the year, in the format of the person's profile**: "22.12" or "12/22", and with the year
  for any other. Mail, chat and every table say it by one rule, which `@coolms/ui-client` 0.1.0-alpha.37 brings.
- **The calendar writes every date in the format of the person's profile**: the title of a week and of a day, the heads of
  the columns, the heading of the events a day of the month does not show, and the days in the quick panel. The title said
  "November 9 to 15, 2026" whatever the person had chosen. A month keeps its name and year.
- **On a narrow screen the calendar can be seen**: the page scrolls to it, and it has a height of its own. The small month and
  the card about the calendar took the room, and a strip of a few lines was left.
- **An invitation says which apps a person uses, and what they see in which spaces.** The window opens with the saved
  presets as cards and says what the chosen one gives; "Custom" shows a chip for each app and a box for each space, with a
  level for each app that keeps content there. What can be given is the server's answer for the section, and no app or space
  is named in the console. The user dialog and the presets show the same two blocks. A server that does not answer it shows
  no invitation button.
- **A task's form opens with what its process already knows.** The form of a task in the Inbox was empty, and whoever
  completed it had to type again what the task was about.
- **The Inbox calls a task by its name**, as "Approve the order", when it is opened, completed or delegated. It showed the
  id of the step, and the key of the form beside it.
- **The question before a file, a folder or a page is deleted says what is true now**: "You won't be able to restore it
  yourself." The server keeps what is deleted for 90 days, out of reach of the person who deleted it. Group presets, which
  shared the words, still say "This can't be undone.": nothing of them is kept.
- **The console no longer asks to listen to a channel that nobody may hear.** Every page asked for it once and was refused.
  Who is online is read from the server, as it was after each refusal.
- **The list of users follows changes by others after an elevation.** It asked to hear of them before the session was
  elevated, was refused, and did not ask again. The lists of group presets and of deletions asked for something the server
  never tells, and ask no more.
- **Documents asks for the shared folder only where a person may open it.** Before the places of the person were known the
  page took the shared folder for granted, and for some people each visit began with three refused requests.
- **The console has an icon in the tab of the browser.** It named none, and the browser asked for one that is not there.
- **The editors page tells the window around it that a file cannot be read** (`coolms.editor.unreadable`), once, when it is
  opened: the Workspace then shows the file in its own viewer. A missing right, a missing file or a server that does not answer
  is not said so.
- **A link put on selected words keeps them**: in the page editor the words selected before Link was pressed were taken
  out, and the bare address stood in their place. They are the label of the link now. A picture, several paragraphs or
  cells of a table stay as they are, and the link goes behind them.
- **Dynamic Chat is called Visitor Chat** on every screen of the console. Addresses and rights keep their names.
- **A visitor's conversation says where it stands**: New until an operator takes it, Waiting when the visitor wrote last,
  Answered when an operator did, Closed when it has ended. New stayed on a conversation that was taken and answered.
- **A dot marks a conversation with something not read yet**, and goes when it is opened.
- **The number on the Visitor Chat button is counted by the server**: the conversations in which a visitor waits for an
  answer, among the ones nobody has taken and the person's own. The list is loaded only while the page or the panel is
  open; before, every page of the console loaded it whole.
- **An open conversation asks for its live channel once the operator takes part in it.** It asked before and was refused.
  What was written until the channel stands is read then, so no message is missing.
- **An operator can end a conversation.** It leaves the list and stands under the new tab Closed, where it can be read
  without being taken. When its visitor writes again it is back in the list, with its messages, and a press on its row
  opens it.
  One that another operator ends stays open on the screen, with the reply that was not sent.
- **What an operator wrote to a visitor stands on our side of the conversation**, whichever operator it was, also under
  Closed, on a server that says who the visitor is. Only one's own messages did, and none of a conversation that has ended.
- **An unsent reply to a visitor waits with its conversation** while another one is open. It was cleared.
- **Visitor Chat on a narrow page** shows the list or the open conversation, with a button that leads back to the list.
- **A link to a visitor's conversation opens it once.** A link to one that was not in the list took it later by itself,
  as soon as its visitor wrote.
- **The times in the list of conversations** are written as in Mail and Chat, in the person's language, clock and date
  format.
- **The title of a week in a calendar** joins its first and last day by a word, "May 25 to 31, 2026", not by a dash.
  It comes with `@coolms/calendar-client` 0.1.0-alpha.19.
- **The calendar at the side shows what was chosen in it**: the list under the small calendar shows the day clicked or the
  month turned to; the next 14 days are only its start. It showed 14 days from today whatever month was turned to. When
  nothing falls on the days shown, it names them.
- **The small calendar marks the days with events by a dot**, at the side and on the page of a calendar, also for an
  event made elsewhere while it is open.
- **A calendar opens in the view chosen last**: Month, Week or Day is kept for the person on the server, one for a wide
  window and one for a narrow one.
- **The list of sites follows its header**: what was typed into the filter of a column, and a click on a column to sort by
  it, changed nothing. The list shows the sites that match now, in the order chosen, and counts those.
- **A document made from a template lies beside it unless a folder is chosen**: the wizard put every document into the
  shared folder by itself. It starts on "Beside the template" now, and from someone else's template the document goes to
  your own documents. With several recipients the documents no longer go to each one's own documents by themselves:
  choose "Recipient's personal documents" for that. A draft kept from before holds a folder nobody chose, so it is not
  offered again.
- **The page of a generation claims no more about its folder than it knows**: it said "None chosen" also where the server
  does not tell this person the folder. A dash stands there now.
- **The window of a route in the file browser** names the methods that this route answers; it named the same four for every
  route. It has no field and no Save any more: the server writes the description itself, and what was typed there was
  shown nowhere.
- **A file kept as a template by "Upload here"** is told with its folder, as a document is.
- **An upload to the media library that gets no answer** says "Something went wrong. Try again." instead of the technical
  text of the lost request. A refusal still says the sentence of the server.
- **The name of a space in the window of a group preset** is as large as the groups in it; it was the largest text there.
- **A file dropped beside its place opens no tab over the admin**: Chrome opened it in a new tab when it missed a drop
  zone, or was a PDF dropped on a text being written. Such a drop is refused on every page and in every dialog, and the
  pointer says so before it.
- **A picture chosen from the media library is in the saved document**: in a Word file and in a document the picture
  button offers images only and puts the original itself into the text. It put in an address, which a save left out.

- **"My files" of the media picker shows the person's own files**: it asked for a folder named by the address the person
  signs in with, and a person's folder is named by the account's id. It asked for files marked as ready, a mark only the
  shared library gives, and a late answer for the shared files took the place of the person's own.

- **Choosing one image always gives the image**: after "plain HTML" was once chosen for page content, a picture chosen
  for a PDF page was not put in, and nothing said so.

- **A workbook's dates follow the person's date format on Workspace's editors page**: a cell with Excel's short date was
  shown as 2023-06-26 there, whatever the profile says. The page takes the address of the person's settings from the
  Workspace manifest. Needs a server whose manifest gives it; without it the dates stay as they were.
- **Group presets have a page** (Identity, Group presets): the named sets of groups an invitation starts from can be
  made, changed and deleted there, and the ticks of an invitation can be saved as one. An invitation already sent keeps
  its groups. The invitation form lists all presets; it was given the first twenty only.
- **Escape no longer closes the page editor over unsaved work**: Escape and a click beside the window closed it at
  once, and what was typed was lost. Both do what Close does now, which asks first; it asks also over the sections of a
  landing page and the page size, which it forgot. The windows for page metadata, folder properties and a user follow
  the same rule, and a page metadata window asks before it changes the language.
- **A form in a window keeps what was typed**: a stray Escape or a click beside it threw a half-written newsletter,
  event, webhook or field definition away. 23 such windows ask first once something was typed; Cancel is still Cancel.
- **Leaving a page with typed translations or mail settings asks first**, and so does closing the tab. Reload on the
  translations page asks too.
- **The media library says why a change was refused**: a move, a new folder, saved details, thumbnails made again and
  the description of a resource answer a refusal in the server's words, where they only stopped waiting. A file that
  was not deleted stays selected, and the message says how many stayed and why.
- **A backup that lacks something says so**: a new backup, the list and the restore preview tell when a bundle does not
  hold every content, and how many, where the server counts them.
- **A refused delete says why**: a page, a category and a font that were not deleted, page fields that were not saved,
  a language that was not added and a field that was not reset give the server's reason under a title that says what
  did not happen, where the message was only "Delete failed" or the like.
- **A collection deleted by somebody else** while it is open in the media library is left for its space, with a word.
  The page used to turn empty.
- **Deleting a page or a file says one thing everywhere**: "Delete about-us? This can't be undone." Pages, the file
  manager, Documents and the media library each had words of their own.
- **Long lists are read to their end**: where a calendar is chosen (the calendar page, the default calendar in the
  profile, a schedule) only the first 20 calendars were offered, and the groups page could show no more than 200
  groups. Both read every page of the list now.
- **A save refused because someone else saved first has a way on**: the page that opens one file said so and offered
  nothing more. It has Reload now, which asks before the changes are lost and shows the file as it is stored, and, in an
  editor that can write one, Save as a copy, which puts the changes in a new file beside this one and opens it. For a
  file deleted meanwhile there is the copy alone. Whatever fails on the way leaves the changes on the screen and says why.
  Workspace's editors page has the same. Its text editor also shows the stored text again once changes are discarded;
  the discarded words used to stay on the screen. Needs the next `@coolms/ui-angular`.
- **The page for one file shows the notices of its editors**: what an editor says by a notice, such as a link that leads
  nowhere or a copy that was saved, was never seen there. Only the admin had a place for them.
- **A template of the Documents library opens in its editor**: an uploaded Word or Excel template opened read-only in the
  viewer, though the same file opens in its editor from the File System. A format with no editor keeps the viewer.
- **To, Cc and Bcc take a name with an address**: `Name <address>`, `"Name" <address>` and several at once, typed or pasted.
  The server reads them. Each one becomes a chip with a Remove button, and only the piece that is wrong is named. Needs the
  server route `POST /api/v1/email/recipients/parse`.
- **The page for one file draws text with the characters it has**: its font drew an x between digits as a multiplication
  sign (`14x2.5`) and `->` as an arrow. Only the drawing was wrong. The copies of `coolms/design-tokens` go to v0.48.0.
- **A diagram changed while it is saved stays unsaved on the editors page**: the page went to reading once the save was
  answered and drew the diagram again as stored, so a change made meanwhile was gone without a question. It stays in
  editing now, and so do words typed in a field that was not left yet. Needs @coolms/ui-client 0.1.0-alpha.33.
- **A file uploaded in Documents stays the file it is**: Upload template no longer offers to make a second copy in another
  format. Upload here, on a folder of the tree, uploads files into that folder and names it; before, it opened the Upload
  template dialog and could only make a template.
- **What people may set takes a list**: a setting that is a list of choices, such as the working days, is drawn with one
  box for each choice. It was a drop-down of single words, and the server refuses a single word.
- **The rights of an image or a collection open as they are**: both dialogs of the media library opened as "Public"
  whatever the rights were, so Apply could open what was closed. They show the present rights now, and when those cannot
  be read nothing can be applied. The three presets of an image work: the server refused each of them. The group of a
  members' collection may look and no longer change, thumbnails are never writable for the group, and the group picker,
  which changed nothing, is gone: the row says which group it is. Apply waits until something is chosen, so a size or a
  file that was closed on its own is not opened by the way, and a refused Apply says why and shows the rights as they are
  by then.
- **What is typed while a save ran is not counted as saved**: a page's fields, a setting, the words of a media file or a
  collection, a form, a translation, a mailbox's password and the four diagram editors keep a change made after the save
  was sent. It stays on the screen, unsaved, and closing asks about it. Areas on a picture and a mail filter take no
  input until their save is answered.

- **Reload shows a blank decision table when the other draft has nothing in it**: the table that was refused stayed on the
  screen, called saved, and the next Save would have written it over theirs without a question.

- **A media file's words in another language stay where they were written**: after such a save the panel went back to the
  main language and still showed the other language's words, and so did the file when it was opened again from the list.
  The next save would have put them over the main ones.

- **The media panel asks before it drops words that are not saved**: selecting another file, closing the panel, opening
  another folder, leaving the page or closing the tab asks first: Save, do not save, or keep editing. The panel also stays
  open when the list is read again. It closed, and the words went with it, whenever anybody added or changed a file in the
  same folder. A language or a collection that could not be read no longer leaves other words in its form.
  While another language loads nothing can be typed, and Escape on the question only closes it.

- **One rule for where a link may lead**: a lead's source, a link in a mail message, a notification's link, an address
  typed in the link picker and the address a mailbox signs in at are all asked of the same rule, `@coolms/ui-client`'s:
  `http`, `https`, `mailto`, `tel`, or no scheme. A phone link in a mail opens now; a lead's source that is no address
  reads as text; a mailbox signs in at an https address only (http on this machine).

- **The page editor says why a save was refused**, in the server's words, such as an address a link may not lead to:
  it said only "Save failed".

- **The Inbox toolbar follows the list**: after a task was claimed it left the list, and the toolbar still offered
  Claim for it, a button that did nothing.

- **The MCP tools page says what each tool asks for**: every tool read "Authenticated", as the page knew only roles,
  which the server no longer names. It shows "Any signed-in account", the API call whose rule the tool follows, or the
  permission it asks for.

- **A task given to a group can be claimed in the Inbox**: Claim was offered only for a task given to the person by
  name, so nobody could take one of a group's tasks here. It is offered now for every pending task of the Claimable
  tab, which lists what the person may claim, by name or through a group.

- **Home folders of deleted accounts can be told apart**: each is labelled "Deleted user", so when a list holds
  several, the folder's own name stands under the label, where the owner's identifier stands for two people with one
  name.

- **The thread reply button has its title again**: it showed the program text of a function instead of "Send", which also stopped the served build (it refuses a build that warns).

- **The invitation form for many spaces and modules**: a group preset to start from (a tick changed afterwards marks it
  changed; only groups are sent), each space as a chip that opens its modules with a count of the ticked ones, the
  modules of no space in a block of their own, and under the choices what the person will get in the server's words,
  with what the inviter may not give held back. A list longer than eight sits in a box with a search; the form scrolls
  inside the dialog, never taller than the screen. Presets and the summary appear once the server offers them.

- **The editors page in Workspace's window shows where the file lives**: Home / Documents (or Drive) / each folder, as
  links before the file's name. A link closes the editor as Close does, asking first about unsaved changes, and asks
  the window to go there (`coolms.editor.go`, @coolms/ui-client 0.1.0-alpha.29).

- **The chat's message input follows the chat input's rule** (@coolms/editor-client 0.1.0-alpha.8, its `chat-input`
  entry): with the formatting bar closed, Enter sends and Shift+Enter makes a new line; with it open (Aa), Enter makes
  a new line and Ctrl+Enter sends; on a phone Enter is always a new line. Aa shows the editor's toolbar and is kept per
  person (`chat.formatBar`). Send is an arrow inside the field, pressable once something is written. A thread's reply
  and the quick panel send by Enter too.

- **The document engine's path is on one line in the tsconfig**, like every other package's, so a tool that lists the
  packages line by line finds it too.

- **When an elevation ends with Edit User open**: the last minute shows a bar with Extend; without changes the dialog
  closes with its page; with changes it stays, its Save reads "Elevate and save", and Cancel asks before the changes go.

- **Edit User is as wide as its form says**: a form whose definition asks for a wide dialog (`dialog: wide`) is drawn
  min(1100px, 92vw) wide, so the Groups tab's lists stand side by side; a form that asks for nothing keeps the medium
  width.
- **Primary group has the select's chevron**, like the admin's other selects, so it never reads as a text field.

- **Each editor opens where its kind does, or where the person last put it**: a document and a workbook in the content
  area, a picture, a diagram and a text file in a window over the admin; the button beside Close moves it in place, and
  the choice is kept for that kind in the person's settings (`editors`). Where the settings cannot be read, the defaults
  hold.

- **An open file's breadcrumb names its folders and itself**: Home / Documents / folder / file (or File System), each
  folder leading to itself; the space's key in the address is not shown.

- **View of a Word document opens the editor's own page in Read**, where Edit and a double click open it in Edit: one
  place for reading and editing, at the file's address with `#view`. A document holding parts the editor cannot show yet
  (kept as locked blocks) is still shown in the viewer that draws them.

- **A preview names the version it shows**: the file list's pictures, a file's preview and the PDF preview of a workbook
  or a deck carry the file's content hash (`v`), so a saved file is a new address and no old copy is shown. The image
  editor still reads the newest bytes without one.

- **A file's own address opens as a page**, also on a reload and from a link: an address under the admin that ends in a file's
  extension (`/admin/files/docs/note.txt#view`) got the 404 meant for a missing script. A navigation now gets the admin; a
  script or a style a stale page asks for still gets the 404.

- **A picture opens in the image editor on the editors page**, as documents and spreadsheets do: a PNG or a JPEG at its own
  address with `#edit`, the page's bar saving it. In the admin, at the picture's address; File System's double click still
  opens the editor's window.

- **A new mail opens a few lines tall and grows with its text**, up to the height of the window below the top bar, as the
  Workspace's does; from there the text scrolls under its tools. Maximized, and on a phone, it fills the window as before.

- **Every folder and file has an address of its own** in File System and Documents: Back and Forward go through the folders, a
  reload stays where it was, and a link opens the same place. A file opens at its own address, to read (`#view`) or to edit
  (`#edit`); Close returns to where it was opened from, else to its folder with it selected. Earlier addresses lead on.
  A link by a file's id (`?file=`) finds it where it is now, after a rename or a move too.

- **No row of its own under the header of an open document**: Word and PDF are in a Download menu beside Read, Edit and Save.
  On a phone one menu beside Close holds the downloads and the rest, and the formatting tools stand right under the header.
  The side by side preview is switched beside the zoom, on wide screens only.

- **The Workspace's editors page says its mode in its address**: `#edit` or `#view`, followed as the person switches, so a
  reload opens the file the same way; the frame's host hears it too, and can ask the page to leave, with the question when
  something is unsaved.

- **A Word file with floating tables is previewed in our own rendering**, read only and marked "Simplified view": the drawing
  library keeps no table where the file places it. Every other Word file is drawn as before.
- **Documents offers Edit** in the bar and the row menu for every file whose kind has an editor, as the server declares it.
  Where editing or deleting waits for elevation the button stays, with a lock, and goes on once elevation is given.

- **Documents and spreadsheets on a phone**: the editors page draws the tools in one row with a menu for the rest, two
  fingers scale the page or the grid and not the bars, and why a file is read only is said once.

- **A picture can be added to a document in the Workspace**: "Insert picture" takes a PNG, JPEG, GIF or WebP from the person's
  computer and puts it into the document itself; one pasted or dropped goes in the same way. It fits the page, a large one is made smaller, and a photograph leaves
  behind what the camera wrote beside it, such as the place it was taken at.

- **The calendar shows which view is open**: the button of the Month, Week or Day shown is marked, and says so to a screen
  reader.

- **An all-day event dragged or stretched lands on the day it was dropped on**: it was written a day early where the person's
  zone lies east of the calendar's. Dragged between the all-day row and the hours, an event is a day or an hour long, as it
  is drawn, where it was left without an end.

- **One event of a series keeps its own place, color, visibility and all day**, saved alone or with the following ones: they
  were left out while the editor said it was updated. A changed type, repeat or choice for non-working days belongs to the
  whole series, and the editor says so instead of dropping it.

- **An event is drawn in its own color, else in its calendar's**, the same one the Workspace shows, in the calendar's grid,
  the calendar panel and the event's color field, where the accent stood for every event. Saving or duplicating such an
  event still gives it no color of its own, and "Use its calendar's color" in the editor takes an event's own away.

- **The Workspace's editors page opens documents**: it gives the document editor its actions, the profiles of the Workspace
  manifest, the document fonts and the admin's shared classes, and reads its state without code made from text, which the
  page's policy refuses. Without a profile a document is not opened, and says so, since the editor drops what it does not know.

- **One event of a series opens and saves on its own day**: the editor showed the first event's day for every one of them, so
  changing only the title of a later event moved it to the first day. Saved for all events, the series moves by what the
  event was moved, and stays where it is when its times were not touched.

- **Saving an event no longer gives it a colour**: one that had none was painted blue by any save in the editor, and a
  new one took the person's own colour. Both keep their calendar's colour, and say so, until the person chooses one.

- **An all-day event reads with its last day**: the editor showed the day after it, which is how the end is stored, and a
  last day chosen there was sent as that end, so the event lost a day and a single day was refused. The editor now shows
  and takes the last day itself and sends the day after. Days dragged in the grid open in the editor as those days, also
  east of UTC.

- **The calendar is built from `@coolms/calendar-client`**, the package every calendar client uses (0.1.0-alpha.7): its
  options, formats, time zone, events and look come from there, so the web workspace's calendar reads the same. With it,
  another person's private item reads Busy and an item with no title Untitled; an all-day item is on its days in the
  calendar's own zone, so a person west of that zone no longer sees it a day early; a person who may only read can no
  longer pick an item up; a holiday's name stays on one line, clear of a month cell's day number, and is said once in
  the week; the repeat mark needs no icon font.
- **Opening a route node to everyone asks once, with the routes it reaches**: a permissions change the server refuses
  once because it opens a node to every signed-in person who is not its owner or in its group asks the person, naming
  the node, the count of routes it reaches and up to five of them. A yes sends the change again with the count it was
  asked about, so a count that moved meanwhile is asked again; a no sends nothing.
- **A declared setting says its choices in the server's words, hides what is hidden, and lists choices from the
  person's own data**: the generated settings form reads a key's `choiceLabels`, `hidden` (stored for its own
  client, neither drawn nor sent) and `choicesFrom` (a route listing the values the person's data allows, fetched once
  per open). A value the server holds stays selectable when the list no longer has it.
- **A failed load says why, never the raw response text**: one rule for what a failure says, the server's declared
  words or else the general phrase, in place of the twenty places that showed a transport message, a body or a status.
- **Every spec runs on Vitest; Karma, Jasmine and Puppeteer are gone**: `npm test` runs the Vitest target in a headless
  Chrome, the admin's own specs and each package's through `src/<package>-specs.vitest.ts`, which `npm run lint:specs`
  keeps complete. When no test ran, the CI step prints the build's errors and says so. 128 locked development packages
  left with Karma, glob 7 among them, and its advisory came off the list.

- **The PDF viewer bundles pdf.js 6.5.1526, clearing GHSA-hq66-cqwq-w95j**: ngx-extended-pdf-viewer 32.0.2 in place of 29.0.1, whose bundled pdf.js 6.1.1164 was open to the high advisory GHSA-hq66-cqwq-w95j (CVE-2026-16633, a malicious PDF running JavaScript on open; fixed in 6.2.108). Its acceptance in `.github/bundled-advisories.txt` is removed. Only the minified renderer the new pdf.js adds is shipped, as for its viewer and worker; scripting stays pinned off and the scripting sandbox unshipped.
- **Chat shows one pane at a time on a phone, as Mail does**: under 600px the conversation list fills the page; an open conversation fills it in the list's place, headed by a Back button that closes it and returns to the list with the focus on its row. A thread opened in it fills the page in its place until closed. Wider, the list and the conversation stand side by side as before.
- **Chat's open conversation is in the address, at every width**: `/admin/chat/<id>`, the list alone `/admin/chat`. A conversation opened from the list alone is an entry of its own in the history; one opened in place of another replaces it, so switching does not stack the history. The browser's Back and the page's own return to the list (on a phone, the list in the conversation's place); a reload or a link opens the conversation it names, reading its one row when it is not on the list's first page. An id the person may not read opens nothing, as before, and the address becomes `/admin/chat` in place. The older `?c=<id>` links are replaced by `/admin/chat/<id>`, and `/admin/messages/<id>` redirects; notifications and the quick panel's open in Chat link the new form.
- **Mail's last mailbox is kept in the person's mail settings** (`mail.lastMailboxId`, `/auth/me/settings/mail`), not in the browser, so every client opens where the last one left off. Picking a mailbox saves it there a second after the last pick, that key alone, over the version just read (a section saved in between is read again and saved over once); a mailbox the server refuses, or a failure, is dropped with no dialog. A last mailbox the settings read back as none, or one no longer in the list, falls back as before. Once, where the settings hold none, the browser's old key `coolms.email.lastMailboxId` is moved there (when its mailbox is in the list) and removed; settings that cannot be read leave it in place and use it.
- **Mail's list second row starts with a box for every loaded message**: it checks all the loaded messages the list shows, is indeterminate while some of them are checked, and is unchecked with none; a press with all checked clears them. It agrees with the bulk bar's Select all and Clear. There is no box while the list shows no message that can be checked, or over search results. The row (box, folder name, filter) now shows with two panes too, under the folders bar, and the filter says its choice there; only with one pane at a time does the folders bar say it instead.
- **Chat opens the last conversation the person opened**: kept once per person in their settings section `chat` (`/auth/me/settings/chat`, key `lastConversationId`), saved a second after the last of a quick run of opens, only that key, If-Match the ETag read; a section saved since (412) is read again and the save tried once more, a refusal (422) dropped. Chat opened at the list alone opens it on a desktop, the address naming it in place; on a phone the list opens with its row marked (`aria-current`), not opened. One no longer read, a section not served or a failed read opens the list, with no error or notice.
- **A detail page's header stays on one line** (ui-angular's header rule): the chips a page also says in its body carry `data-said-elsewhere` and give way before the title is cut -- a site's host (and its slug where the title or the content root's path says it), a schedule's state and kind (and its slug when it has no name), a site's member count (its members page lists them), a contact's visibility and linked user, a lead's channel, a call's direction and state. A chip said only there stays: a site's active state and your roles on it, a site's read-only, a lead's status, a missed call.
- **Enter sends a chat message again in a conversation opened after the page was drawn**: the key was bound only to a composer present when the page first drew, which there never is.
- **A chat message's paragraphs are one empty line apart**, in the conversation, a thread and the quick panel, so a typed blank line and a pasted one look the same; an empty paragraph is that empty line, never a gap of its own. The quick panel's paragraphs had the browser's own margins.
- **Only a message moves a conversation in Chat's list and quick panel**: its place is its last message's, or when it was started while it has none, never when it last changed.
- **The Calendar's title, its mini calendar's month and the quick panel's days are written in the interface language**, not the browser's.
- **The design-tokens lock check asks GitHub's API with the job's token**, so the limit on requests without one no longer makes it unevaluable (403).
- **katex `^0.19.1`** (was `^0.18.11`, a deprecated release).
- **Message inputs draw no focus ring**: Chat's composer, a thread's reply, the quick panel's field and Mail's quick reply have the edge `--cms-border-input` at rest and `--cms-border-input-focus` while their text has the focus, at one width (`cms-message-input` in styles.scss). The buttons beside them and every other field keep their rings.
- **The inline-style check passes and runs in CI**: the fonts page's styles are plain strings, not joined from pieces (the CSS is the same), and the admin suite's job runs `npm run lint:styles`.
- **Mail's search goes on by itself**: each section under the results ("More results", and "More results: <mailbox>"
  once Search other mailboxes is pressed) reads its next page when its end comes into view, one call for a page, with a
  "Loading more results…" row; at the end the list just ends. A page not read says so with Try again and is not asked
  for again by itself; a rate limit counts down and goes on. The Load more button is gone. Search other mailboxes is the
  first row under More results, and its results open there, above the open mailbox's.
- **Mail's list says when the mailbox last synced by the dates rule**: "Synced at 09:12" today, "Synced yesterday at
  22:44", then the weekday, the day and the year. A hit of another mailbox names its folder as that mailbox does.
- **Mail's sentences to a person speak of their mailbox, not of a server**: the search's, the note on a folder too large
  to sort by date, the note on a copy no longer kept, the Trash line, a folder's tooltip, and a message gone at the
  provider ("This message was deleted in your Gmail mailbox."). Settings that configure a server, and the reasons a
  move or a folder action was refused, keep their words.
- **Mailbox settings from Settings > Email > System mail**: a button opens the system mailbox's settings over the page,
  by its id, once the state was read; an address with `?mailbox=<id>` of the system mailbox does the same, on the pane
  `settings` names, and says `oauth`'s outcome. The notification destination `email.system_mail.settings` goes there. An
  administrator who may not read a mailbox is not offered the addresses it sends from.
- **The elevation prompt says a second factor was reset**: an elevation ended for the reason `factor_reset` reads "Your elevated session was ended at {time} because your second factor was reset." An unknown reason still asks plainly.
- **An open message in Mail draws no empty header field, and a text message reads as text**: From, To and Date are drawn only with a value, and a plain-text body is in the normal text font, its line breaks kept and its web and email addresses links (`@coolms/editor-client/plain-text`, http, https and mailto only), in place of a monospace box; it is never read as HTML. Chat's messages, on its page and in its quick panel, link the addresses in their text the same way; existing links and code are left alone.
- **The open message's subject in Mail is one step larger** on the type scale (22px, title-lg; 18px, title-md, on a phone), semibold, and a long one wraps onto more lines instead of being cut.
- **The file manager's Upload is the bar's first action, its one filled button**, before New Folder, once the server's files tree puts it there: the layout is unchanged. New is a menu of the file kinds the server offers, in the bar and in the right-click menu over empty space (a submenu); choosing one asks for the name and creates that kind. In a folder the person cannot write in, Upload, New Folder and New stay, disabled with the server's reason: the page reads the open folder's write permission with its listing and gives the tree `_hasFolder` and `_canWrite`, the right-click menus included. The page draws no focus ring around itself (it takes focus only so its keys follow it), and the list's Size and Permissions columns no longer run together.
- **Mail and Chat filter their lists from a menu button** (ui-angular's `cms-filter-menu`), in the list's second row: the folder's name, or Conversations, cut with an ellipsis, and the filter at the row's end -- a funnel icon on All, the filter's name with the accent otherwise. The choices are the filter nodes of the list's tree (Mail: navi.toolbar.email.list), and none of the page's own: a tree that declares none, or does not load, has no filter button and the list is not filtered, and a choice whose value the page cannot apply is not shown. The marked default is always one of the choices; one the page cannot apply leaves no filter. Mail's filter the rows read so far (the next pages are read as ever and filtered the same way). The chosen one is kept while it is chosen. Choosing one starts the list from its top. On a phone there is no second row: the filter is an icon beside the search and the title says it ("Inbox · Unread", "Chat · Unread"); with under 24px of the folder's name left, the title is the filter's name alone and never starts with the dot. Mail does the same wherever one pane shows at a time.
- **Mail's header spans the page again**: the envelope and the tree's title (Mail), Compose the one filled button and More (⋯) holding Add mailbox, Mail settings and Import, each with the tree's state and reason. The mailbox card heads the folder column; the column is no longer widened to fit a head.
- **Chat reads its tree, navi.toolbar.chat.list**: the page header takes the tree's title, its header primary (New chat) as the one filled button after the Online status control, and its other header nodes under More (none: no More). The column's own New and Channels buttons are gone.
- **The design-tokens lock check asks GitHub again on a 5xx**: `tools/design-tokens-lock.mjs --network` asks a URL again after 2 s and 5 s when GitHub answers 5xx or the request cannot be made, and is unevaluable only when the third try fails too. A 404 stays a mismatch and any other 4xx stays unevaluable at once.
- **The product is Mail wherever people see it**: the mailbox settings panes name their owner Mail (was Email). The address and the medium keep their words ("Email address", a field labelled Email).
- **The file manager restarts a folder whose page link is no longer valid**: a next page refused with `/errors/page-link-invalid` (409) reads the folder's first page again, once, the selection kept by id (a file picked on a later page stays picked). A second such refusal before a next page is read, or any other refusal, is the error as before.
- **Attach from Drive restarts the folder on the same problem**: the loader hands the files picker a restart for `/errors/page-link-invalid` (409), ahead of denied and failure; any other 409 stays a failure.
- **Mail is headed by the section head** (ui-angular's `cms-section-head`, the components contract's `section-header`): where the folders show beside the list, row 1 of the left column holds the title, Compose and More (Add mailbox, Email settings, Import, as the tree serves them) and row 2 the mailbox card; with one or two panes, or no mailbox, the head spans the page. The title is the tree's title node, "Mail" until it answers; the quick-access button says Mail. Compose is greyed with the server's reason while the selected mailbox needs a new sign-in (`_mailboxNeedsReconnect`, from the mailbox's `connectionNeedsSignIn`).
- **No empty rows and no row dividers in Mail**: the message pane no longer keeps an empty header row (nor, with two panes, an empty row beside the Folders bar) above the subject; the lines under the list's top row, the search row and the message's action row are gone. The lines between the columns stay.
- **Chat rows write dates by the kit's one rule** (`DateTimeFormatService.row()`): the time today, yesterday and the weekday in the person's language, the day and month this year, the full date before it; no more "now", and the year shows on an older date.
- **Mail rows are three lines at every width** (the sender and the date; the subject; the preview), at least `list-row-height-three-line` (84px) and taller at a larger font: the compact density is for Drive's list, not Mail's. The design tokens' copy moves to v0.14.0.
- **Compose heads the mail page's left column**, above the mailbox card, as in the Workspace; the header keeps the toolbar's other actions (Add mailbox, Email settings, Import).
- **The empty reading pane says what the server declares for it** (design-tokens 0.14.0, `state`, `empty pane`): the message tree's node whose action is `empty`, shown while the pane states `_empty`, its label, description and icon; "No message selected" until the node is served.
- puppeteer 25.18.1 (test tooling only): the karma config is async, since puppeteer is ESM only and its `executablePath()` a promise; it is read only when `CHROME_BIN` is not set. It clears basic-ftp GHSA-c475-qrg2-pj4r, GHSA-5pm8-86m8-9m6r and GHSA-r4jh-29pc-gfqr, extract-zip GHSA-7pqw-9j4j-h8q3 and GHSA-jmr9-qjv8-65gv, and zod GHSA-mrhx-c7xc-m3w5, whose lines leave the advisories list.
- **The mail image bar is the server's** (`navi.toolbar.email.remote-content`, and the message's `remoteContent`): one
  row with the server's sentence and the tree's actions in its order, the first as the main one, each with its short
  label at phone width. Load images, Always show from this sender and Stop are answered by the server, and the frame
  shows images when the server says they are allowed. An action the tree disables for this message stays in sight and,
  pressed, says why in the server's words ("Not available right now" when the node gives none). A close appears only when images are allowed for this message alone.
- **Quick reply** reads "Reply…", is named for its sender ("Quick reply to …"), and its Expand shows the full-screen
  icon.
- **The mail folder menu is the server's tree as it serves it** (`navi.toolbar.email.folder`), the same as the
  Workspace's: each item drawn by its node's label and icon, in the tree's order, offered where the folder's flags and
  the node's condition say. The page's own stand-in tree is gone: no tree served, no menu and no New folder at the foot.
  Move (to another folder, the name kept, never into itself) and Delete folder are handled; Delete runs as a job like
  Mark all as read and Empty. Empty and Delete ask the preview the node's `meta.confirm` names, show its title, words
  and confirm label as given, and offer the confirm only when the preview says it is possible; otherwise its words
  are said and nothing is offered.
- **A folder row shows its unread count only.** The total, and how much of a folder is stored so far, are in the row's
  tooltip; the stored-so-far bar under the row is gone.
- **Mail list, thread and search dates read as the Workspace's**: the time today, "Yesterday", the weekday, the day and
  month, or the date with its year, in the interface's language (ui-angular's `row` format).
- **Every live screen reads again when its channel comes back.** After a reconnect, or after the server ends a channel
  and the fresh token is granted, nothing published meanwhile is replayed, so: the mail page reads the open mailbox's
  folders and list, every mailbox's unread number and its running folder jobs again (`mail.resync`); the aliases
  section reads its list; the notification bell, the calendar's events card and a document generation's page read
  again; the live-calls wallboard seeds itself again from the call records. Chat, the dynamic chat queue and an
  incoming call already did.

- katex 0.18.11: GHSA-238p-pmpm-9mq7 (low, prototype pollution bypassing trust) is cleared. Formulas render as before: katex 0.18 renames its classes (`base` to `katex-base`, `strut` to `katex-strut`), and the stylesheet loaded is always the same version's.

- **A message's original shows in the reading pane, in the message's place.** Show original no longer opens a viewer
  over the whole page: the source replaces the message in the reading pane, under the pane's row, and the view toggles
  from the row and More actions as the server's message tree declares (`navi.toolbar.email.message`). While the message
  shows: Show original and Download message (.eml). While the original shows: Show message (in the row), Copy source
  (in the row while it fits, behind More actions first on a narrow row) and Download message. The view is kept from one
  message to the next; Show message, Escape in the pane or closing the pane brings the message back; there is no
  switch row. Long header lines wrap inside the pane,
  nothing scrolls sideways. Copy source and Download message say what they did, or why not, under the row. The page
  states `_view` (`message` or `original`) in every set of message facts -- the open message's, the checked rows' and a
  row's menu -- since a condition on a fact not stated is false and Show original asks `_view` is not `original`.
- A sidebar item that opens in a new tab sends no referrer (`rel="noopener noreferrer"`).

- **A message's sender is the server's words.** The list, the conversation, the search hits and the header while a
  message opens show `senderText`: the name, else the address, else the server's words for a message with no sender
  ("(no sender)", in the person's language). The admin's own "(unknown)" is gone.
- **A folder's menu offers what the server's folder action tree declares, by its names.** The admin reads
  `new-folder` (New folder inside) and the list-level `new-top-folder` (New folder below the list, while
  `canCreateTop`), the names the server serves, in place of the names it used before the tree was served; `move` and
  `delete` stay out until the admin has their dialogs. A folder offering nothing opens no menu.
- **A refused call says the server's detail, and a fault the one generic sentence.** Archive, delete, undo, move,
  read and star, a folder's rename, move, Mark all as read and Empty, opening a message or its original, an upload, a
  compose prefill and opening a message from the mail server say a refusal's (4xx) `detail` as the server gives it, a
  validation refusal's first field message when it gives no detail, and "Not available right now" when it gives
  neither; a server fault (5xx) or a lost connection says "Something went wrong. Try again.", never its own text. The
  admin's words per problem type are gone; the type still drives behaviour (a row taken out, a busy folder, Retry).
  A failed send is unchanged for now.
- **A refusal the server gives a sentence for says that sentence, as given.** The refused of a bulk archive, a bulk
  delete, undo or permanent delete say how many and the server's sentence (`reasonText`); a failed folder job says its
  sentence; a read or star change the server refused after answering (`mail.flag.refused`) says "Couldn't mark as
  unread: " and its sentence, never its old `reason` field nor words for its code. A refusal without a sentence (a
  whole call that failed) is said as before.
- **A disabled action says the server's sentence for it, as given.** The message's row, the checked-rows bar and a
  row's menu show the node's `disabledReasonText`; the reason's code is no longer turned into words here, and a node
  that gives no sentence says "Not available right now". One wording in every host, translated on the server.
- **A message action the server disables for a reason says the reason, in the row, the bar and the menu.** An action
  whose node's `disabledWhen` holds is drawn disabled with the words for its `disabledReason` code (for Archive blocked
  by a hidden All Mail, the same sentence as its refusal), or "not available now" for a code without words or none.
  The message's row, the checked-rows bar and a row's menu say the same. Needs the context menu's reason words from
  ui-angular.
- **A folder too large to sort by date says it keeps the mail server's order.** The list reads `X-List-Order` from the
  folder's first page; when it is `server`, a line above the rows says "Shown in the mail server's order: this folder
  holds too many messages to sort them by date." In date order, or from a server that does not say, nothing is shown.
- **A mailbox signing in through a provider names it as its owner writes it.** The Connection screen reads "Signs in
  through Microsoft" or "Google", not the provider's key ("microsoft"); another provider has its first letter
  capitalised, and none still says "its provider". The mailbox editor's provider labels fall back to the same names.
- **Opening a message never waits on its body.** The message pane opens the moment a row is chosen, a stored row, a
  server row or a search hit, with the row's subject, sender and date and "Loading message…" (a status) where the body
  goes; nothing is disabled meanwhile. Choosing another message, Back, or leaving the folder or the mailbox aborts the
  pending request, and an answer that arrives anyway never opens over what was chosen since (before, a server row still
  being stored opened over a row chosen after it, and a folder changed mid-load showed the old message). A load that
  fails says why in the pane, by the server's reason, with Try again; the one 404 says the message is no longer here and
  takes its row out. A server row's open names the server rows just before and after it, and a stored row's open the
  stored rows beside it (`prefetch`), so the next one opens at once.
- **A reply draft once in the compose window stays out of the quick reply, after a reload too.** Every draft create
  and save says where it is written (`composedIn`): `quick-reply` from the quick reply, `window` from the compose
  window (new message, reply, reply all and forward). The quick reply puts a found reply draft back in its box only
  when it says `quick-reply`; one that says `window`, or nothing, shows as the Draft line with Open and Discard, so
  after a reload or on another device a draft the window held no longer comes back into the box. Expand saves the
  draft at once as the window's. The page still remembers the drafts a window held, for the moment before that
  window's save has landed. Show original's sentence for a message the server answers 404 now reads "This message
  is not there any more.", as the app says of gone conversations and files.

- **A compact compose window and quick reply.** Docked, the compose window is 600 px wide (560 to 640) and at most
  about 70% of the viewport tall, its header buttons at least 36 px; where one pane shows at a time it is full screen
  with Minimize and Close only, at least 44 px. From, To, Cc, Bcc and Subject are compact lines with their labels in
  one column, still real labelled fields (From read only on an answer); Cc and Bcc are links at the end of the To line,
  each opening its own line, and the editor takes the remaining height. The quote is collapsed behind a ••• button
  (aria-expanded) with Remove quote beside it, and opens in a framed box at most about 320 px tall, in the same sandboxed
  frame. The foot is Send, Attach files, the saved state, More options (Plain text, a checkable item) and Discard draft.
  Plain text shows the formatted body as text; switching back without an edit restores the formatting exactly, and
  after the plain text was edited it asks first, since the text then becomes paragraphs and the formatting is lost.
  The quick reply is one line: attach, "Reply to <name>…", Expand and Send, which waits for text; its files and size
  meter show above it once there are files, and it spans the message pane from edge to edge. While its draft is in a compose window the line says so with Show it;
  after that window is closed with the draft kept, it shows the draft's first words with Open and Discard (the same
  10 s Undo), and never puts the text back in the box.

- **The mail toolbar states whether Archive is blocked.** The facts the message toolbar, a row's menu and the
  checked-rows bar read carry `_archive` beside `_anyCanArchive` (kept as it was): `can` when the server says the
  message can be archived; `blocked` when it cannot, the mailbox list says why (`archiveBlockedBy`, such as
  `all-mail-hidden`) and the message is in the folder in the inbox role; `no` otherwise. Over several checked
  messages it is `can` if any is, else `blocked` if any is, else `no`. A mailbox list without `archiveBlockedBy` is
  never blocked. Nothing is drawn differently yet: the fact lets a served Archive node show disabled with its reason
  instead of not at all.

- **Empty is off, and archive on Gmail says how to fix All Mail.** The folder menu offers no Empty while the server
  has turned it off; a refusal says Empty is off for now, or not yet available on Gmail. An archive refused because a
  Gmail account hides All Mail now says how to show it: in Gmail settings, Labels, All Mail, Show in IMAP.

- **One mail pane fills the screen again over the saved pane widths.** On a phone, or wherever one pane shows at a
  time, the folders and the list filled only the person's saved splitter width (230 and 340 px by default), since
  the splitter writes that width on its pane inline. The one-pane rules now win over it, as the two-pane rule
  already did; where three panes show, the saved widths stand.

- **Empty Trash or Spam.** A folder row's menu offers Empty only where the folder tree's `canEmpty` is true. The
  server's preview (`GET .../folders/action-preview?action=empty`) is shown first, its title, words and confirm label
  as given, in a destructive confirm; confirmed, the folder is emptied with the preview's `uidCeiling` and
  `uidValidity`, so mail that arrived after the preview stays. It runs as a job like Mark all as read (busy row,
  `mail.folders.job`, or reading the job without realtime); the removed rows leave the list as they are reported
  gone. Each refusal has its own sentence (not emptiable and its reason, a legal hold, a running action, a folder no
  longer there); a folder renumbered since the preview is previewed again and its new count shown, never emptied with
  the old numbers.

- **Folder actions in the mail folder list.** A folder row's menu (right-click, a long press on touch, or Shift+F10
  and the Menu key) offers Mark all as read, New folder inside, and Rename or move, each only when the folder tree's
  flags allow it (`canMarkRead`, `canCreateChild`, `canRename`); a busy folder offers none. New folder sits at the
  foot of the list when `canCreateTop` allows a top-level folder. Mark all as read runs as the server's job: the row
  shows a spinner and says which action runs until `mail.folders.job` tells its end, or, without realtime, until a
  read of the job (at a growing interval) says it ended; a failure says its reason in a sentence with Retry, and a
  folder-busy refusal names the running action. A create, rename or move the server refuses says why inside the
  dialog, with no retry of the same ask.

- **TipTap 3.33.1.** Every `@tiptap/*` package moves from 3.31.4 to 3.33.1 (`^3.33.1` in
  `angular/package.json`). Besides TipTap itself, the lockfile moves only what it brings in: `linkifyjs`
  4.4.0, and `prosemirror-commands` 1.7.2, `prosemirror-dropcursor` 1.8.4 and `prosemirror-history` 1.5.1.
  The HTML every admin editor configuration produces for a set of 38 typical documents is the same as before.

- **A mail draft deleted elsewhere keeps what was written here.** A save refused with 404 (the draft was deleted
  on another device while its change event was missed) no longer drops the text: the quick reply or the compose
  window keeps it, saves it as a new draft, and says so.

- **Show original says when a message is not found.** Any 404 other than the source-gone one (a missing
  message, or one the reader may not see) now reads "This message is not there any more." instead of the generic
  failure.

- **The signed-in sessions page.** A row's menu ends that sign-in, ends all of that person's sign-ins, or opens
  the account. Every column sorts and filters, by the grid's declared definition, and the toolbar groups the
  list by person. Browser and device show as columns.
- **View a message's PDF or image attachment.** An attachment gets View when the server's `viewAs` says pdf or
  image; `none` means no View, whatever the declared type. A row without `viewAs` (an older server) gets it only
  for a declared `application/pdf`, PNG, JPEG, GIF or WebP, never SVG; the file name is never read. A PDF opens in
  the app's PDF viewer, an image in a preview over the page; both from the download's bytes, fetched with the
  session, never in a new tab. The preview shows the image only when the download is served as PNG, JPEG, GIF or
  WebP, under that type; Escape closes it and focus goes back to View. Each viewer's label names the file and the
  kind detected. Download and Save to my files stay on every attachment. A PDF opens only when the download is
  served as `application/pdf`; anything else says to download it instead, as for an image.

### Changed
- **The mail screen's pane widths are saved per person, and the splitters work from the keyboard.** The two splitters
  are named "Resize folders" and "Resize list"; arrows move them by 16px, Home and End take a pane to its limits,
  Enter resets it. When a drag or a key ends, both widths are saved to the person's interface preferences
  (`PATCH /auth/me/preferences`, `uiPrefs["admin:mail:panes"].columnWidths`, folders and list in px). On load the
  browser's cache is read first, then the server's widths win when `GET /auth/me` answers, clamped to today's
  limits (folders 200 to 380, list 280 to 620). The message pane keeps at least 360px: as the window narrows, the
  list gives way first, then the folder column; the chosen widths come back when there is room. Needs the kit's
  focusable `cms-pane-splitter`.
- **The mail screen's panes start with one row of actions, the same height in each** (the kit's `cms-pane-toolbar`).
  The list pane's row is Refresh, busy while a sync runs, with "Synced at" at its end; Refresh comes from the server's
  `navi.toolbar.email.list` once that tree is served, and is the page's own until then. The message pane's row is
  above the subject, kept at its height while no message is open; the checked rows' bar uses the same row. Both
  message rows draw the server's toolbar nodes (`navi.toolbar.email.message`) that the page has a handler for, and
  map only what a node carries: a node with no `group` is in the one group in the tree's order, and one with no
  `overflow` number never goes behind "More actions". The served nodes carry neither today, so these rows hide
  their labels when narrow and do not overflow until the server sends the fields. An action chosen by key opens
  its second step (Move's folders, Delete's choice) under its button. The folder column starts at the panes' top,
  its first element level with their rows, and its content at the page header's content edge (it was 8px short).
- **The mail rail draws the server's folder tree**, nested, ordered and named as the server answers: Inbox, the folders with a role, then the rest by name, a server's own containers such as Gmail's left out, and a role's name in the reader's language. The admin no longer sorts or names folders itself: the open folder's title, a search result's folder and Move use the tree's names and order too. A folder that only holds folders opens nothing. A tree that cannot be read shows the error with Retry instead of a list. The flat folder list and realtime changes still move the counts, matched by path, and never a row.
- **A mailbox's settings open from its card.** One gear, on the mailbox card, shown when the server offers the settings; the page's action bar no longer draws a second one. Email settings at the top right holds mail-wide settings only.

### Added
- **A quick reply at the foot of the open message.** One "Reply…" line, inside the message pane's one scroll region:
  under the message, and at the pane's foot when the message is shorter than the pane, so it never moves up when the
  message gets shorter. Choosing it opens the reply's composer there; Reply scrolls the pane to it, opens it and
  focuses it. It sends as a reply always did and folds back to the line. Reply all and Forward open the dock.
- **Attachments in a new message, a forward or a reply.** Attach files offers From device, an upload, and From files, a picker over the
  person's own files and everything they may read; a file from there is attached by reference and read at send. Each
  file is a chip with its size, its upload's progress, why it was refused, and Remove. Beside them is the size used
  and, when the mailbox has a limit, what is left. A file still uploading, or one refused, holds the send back. A
  send refused because a file is no longer there marks that file. A send over the limit shows the size the server
  measured. A reply takes attachments the same way.
- **Refresh in the mail list.** It asks the server to sync the open mailbox now, shows that it runs, and says when the mailbox last synced. If no answer arrives within a minute, the list is read anyway.
- **A stopped mailbox can be retried from its settings.** The Connection pane shows what the provider said and when, for those who may manage it, and a Retry button beside the status. Reconnect stays beside the sign-in.
### Changed
- **The mail rail is one mailbox card above that mailbox's folders.** With more than one mailbox the card opens the list of them, each with its unread count, so a long list no longer pushes the folders down.

### Fixed
- **A page in the admin no longer scrolls as a document.** The shell was the full screen height, so anything else in the body, such as a 36 pixel toolbar on a development server, added a scrollbar beside the panes. The body is now the screen's height and the shell takes what remains.

### Changed
- Corner radii that spelled out a token's value name the token. Nothing changes on screen.
- **Design tokens at v0.7.0**, from v0.3.0. Muted text and the danger colour are darker in light and danger is lighter in dark, for contrast. Every pair measured is at least 4.5:1. The fallbacks in the stylesheets follow the new values, and the top bar's menu items read the touch target token.
- **On a phone the sidebar is a rail** that opens over the page, and a phone does not change the person's saved choice for wider screens.
- **What people may set, for the whole installation.** The settings page for it draws each setting's default and lock from what the server declares, instead of showing stored values as text.
- **My Profile's settings are drawn from what the server declares.** Tabs: Personal, Language & region, Appearance (with the admin console's own settings), one per module, Security with the signed-in sessions. Language lists the server's supported locales. A locked setting says "Set by your administrator". The old Preferences and Interface forms and the Calendar tab's moved fields are gone.
- A person's console settings are declared in `theme.yaml` and read: rows per request on the lists, the default view on the explorers, and the sidebar's state kept on the server.
- **The Override Field dialog's switches are the kit's** (`.cms-toggle`): they drew two dots when off and a tick when on, a collision between Bootstrap's `form-switch` and the kit's global checkbox rules. Pressing a switch's name toggles it.
- **Email names a folder by its role.** A folder the mail server marks with a special use reads Inbox, Sent, Drafts, Archive, Spam, Trash, All mail or Starred, as in the web Workspace, where it read INBOX, [Gmail]/Sent Mail or Junk E-mail; any other folder keeps its path. In the folder list and the phone's folder bars.
- **Email on a phone: the browser's Back closes a pane.** The folders and an opened message are in the address (`?pane=folders`, `?pane=message`), as entries in the history, so Back (or a phone's back gesture) returns to the list rather than leaving the page; the page's own Back steps back through the same history. 600px and up are unchanged.
- **Email on a phone: the folders pane has its own Back** ("Back to <the current folder>"), and the note under Raw source says the raw source is missing ("No raw source stored for this message."), where it said the body was.
- **Email fits a phone.** Below 600px the page shows one pane at a time: the message list; the mailboxes and folders behind a button naming the current folder, put away once one is chosen; and an opened message, with Back to the list. A message still loading when Back is pressed does not open when it answers. The pane dividers are hidden there. 600px and up are unchanged.
- **No count under a failed read.** A list page whose read failed no longer says a count in its footer ("0 schedules" under "Failed to load schedules"); the count returns with a read that succeeds. 13 list pages.

- **The top bar fits a phone.** Below 600px the breadcrumb and its divider give their room (the page header already says where you are), the logo and gaps tighten, and two or more plain panel toggles go behind one "More panels" menu (order and names kept, the elevation noted). The bar's items are 32px there, a stated exception to the 44px touch target until the modules' top-bar items have a menu form; 32px is above WCAG 2.5.8's 24px minimum. An administrator's full bar fits at 390, where the profile ran past the right edge.
- **A failed read that stands in place of a page's content is the state component's error state** (`cms-state kind="error"`), with Retry where the page had it: the detail pages (a call, a contact, a lead, a schedule, a site, a process), the lists whose grid stays mounted hidden, the designers, the cockpit, Settings, Email's mailboxes and messages, and the rest -- 40 in 36 files. A refusal for want of elevation is still the elevation state, and a plain refusal is said as one. Four banners stay banners, beside content still shown: a failed restore, an older page and a version's changes in the page history, and a failed next page of mail.
- **Media: a list refused for want of access is said as a refusal** (`cms-state kind="denied"`), not as an empty
  folder.
- **My Profile: the Mail and Calls tabs show their reads with the one state component** (`cms-state`): "Reading your
  ... settings", then the form, or the error state with "Read them again" (and Elevate, for a refusal for want of
  elevation).
- **My Profile, Calls: settings it could not read are no longer shown as the defaults.** The tab showed the defaults
  in place of a failed read, and its Save would have stored them over what was kept. It now shows no form until the
  settings are read (`CallOverlayPreferencesService::readStored()`, a read that lets a failure through; the overlay
  keeps `refresh()`).
- **My Profile stacks at phone width.** Side by side, the 200px panel left the tabs about 80px at 390.

- **Page properties: the `scripts` and `styles` cards ask for an https address and its integrity hash**, instead of a
  name and a value, and say what a change needs: each file on the site's allow-list with that very hash, in an
  elevated session. Every other card is unchanged.

- A site's page has an "Other hosts" card: each other host either serves the site as its host does, or redirects to
  it (permanent or temporary), edited as a list and saved whole. It shows what the server refuses in its own words,
  names the hosts the server does not trust yet, and says whether the section is a redirect. The section form switches
  a section between a site and a redirect (its target, the kind of redirect, and whether the path is kept), and is
  opened from the site's page with the whole section, so a redirect section is never shown or saved as a site.
- A call's remote ICE candidates may arrive as one signal, `{ candidates: [...] }` (a device that gathers several close
  together sends them so): each is taken in its order, as if it had come alone -- held until the remote description is
  in, then added. A lone candidate is taken as before.
- `npm run kits:build` builds the libraries the admin compiles as libraries of their own, in dependency order (each
  against its peers' built `dist/`), and stops at the first that fails; `npm run kits:watch` keeps each in watch mode,
  started after the ones it imports, so an edit to a kit rebuilds its `dist/` in a few seconds.
- A send the provider refused says so in the provider's words: "Microsoft refused the message: <code> — <message>"
  (Google for the Gmail API), with a plain hint for the codes that need one (an Outlook account not yet verified on
  the web, an address with no Microsoft mailbox, Gmail's daily limit), and what became of the message.
- A failed send names the server it failed at, where the server's problem says (the SMTP host, or Gmail API /
  Microsoft Graph). Unreachable says the message was not sent again: since the server reads silence after the
  message as unknown, unreachable means it never went out.
- A mailbox's Connection pane chooses how it sends: Auto (through the provider's API -- Gmail API, Microsoft
  Graph -- where it can be used, else SMTP), API only, or SMTP only. The pane says what the choice does for this
  mailbox, says "not checked yet" where no send has found out whether the API can be used (never taken for yes), and
  why it cannot be used where it cannot, with what to do: reconnect to grant sending, or the administrator enables it
  for the installation (outside CoolMS). A failed send now says its cause by the server's problem type (unreachable,
  sign-in refused, a recipient refused, ...); an unknown cause says whether it went out is not known.
- Delete in Email moves the messages to Trash at once, without asking, and offers Undo for six seconds; the undo
  brings back exactly the ones moved. A permanent delete, in Trash, says it isn't available yet and asks nothing, until
  the server deletes permanently; then it is the one delete that asks. A message the server refuses stays in the list
  and is said why in the page's words: no Trash folder, no move, the folder it came from gone (move it instead), no
  longer in Trash, a copy out of date (reload the folder), a folder changed on the server (try again after it
  refreshes), no longer existing. The Trash view says when the mail server empties it, only where that is known for the
  mailbox's provider. One request per action (`POST /email/messages/delete` and `/restore`), not one per message.
- The shell's routes answer GET and HEAD only; any other method never reaches the shell (the router's 405, or an
  application's catch-all route -- in CoolMS, its 404). They named no methods, so a POST to `/admin` answered with
  the shell too.
- `npm test` leaves no build output behind. The karma builder writes each run to `angular/dist/test-out/<uuid>` and
  removes it only on a normal exit, so runs stopped otherwise piled up there (39,218 files in one clone).
  `scripts/run-tests.mjs` now runs the suite and cleans `dist/test-out` before the run and after it, however the run
  ended, including when the process that started it dies without passing the signal on, as npm does on SIGTERM.
  With no other run going on in the tree, everything there is a leftover; with one going on, its output is kept.
- Four pages take the shared page header and draw no back link of their own; the breadcrumbs lead back. The
  calendar's error state, the CDP subject and the image map's regions lose their back links, and the UI kit's own
  header becomes `cms-page-header`.
- The admin suite names every failing spec: a `failed-specs` reporter in `karma.conf.js` prints each one by suite
  and name with its messages, and CI prints them and annotates each; a run without that list is UNEVALUABLE.
- CI runs on the Node the served admin is built with (24.18.0, `angular/.nvmrc`), not the latest Node 22; the
  admin suite checks its Node against that file before it runs.

### Added

- **A site's page has an External scripts and styles card: its allow-list.** The only files from outside the site its
  pages may load, each by its exact https address and integrity hash. Add one (kind, address, hash) or remove one; both
  are elevated acts, and a refusal is shown in the server's words: an address that redirects or is not https, a
  malformed hash, or a file a page still names. Built against `/sections/{id}/script-sources`.

- **Identity has a Signed-in sessions page.** It lists who is signed in, since when, from where (address and browser)
  and with which audience, 30 a page. A selected row can end that sign-in (its tokens stop working and its live
  connections close) or every sign-in of its person. Both ask first, and say when the ending signs the reader out: their
  own sign-in here (the row the server marks current), or all of their own account's. The list is people's data, read in
  an elevated session only: without elevation the Elevate state stands in its place. Built against `/auth/sessions`.

- **A mailbox's settings have a Filters pane.** Filters sort arriving mail: conditions on the sender, recipients,
  subject, body, a header, an attachment or the size, then move it, trash it, mark it read or flag it, on the mail
  server too. The list turns them on and off, reorders and deletes them; one is edited below the list and saved with
  the pane's Save. Built against `/email/mailboxes/{mailboxId}/rules`.
- **The page editor says which frame draws the page.** Above the body, every page shows its frame, where that frame
  was chosen (set on the page, inherited from a folder, the section's own, or the theme's default), and what renders
  its content. When an edit would not show, the line becomes a warning: the frame does not draw the page's content,
  or nothing renders its content type. The warning depends on whether the frame actually draws the content, not
  just on whether a frame is named.

- **The dial pad shows the call while the platform places it.** Placing the call to a number now shows it with its
  elapsed time and a Cancel. If the platform gives up, the pad says "Call not placed — retry?" with the reason, and
  Retry asks again. Retry only ever runs on the person's click. Clicking Call while a call is placing shows that
  attempt and sends nothing, and closing the pad keeps it, so reopening shows it again. Needs the backend that
  answers `POST /call/originate` with `placing` and adds `POST /call/{callId}/cancel`.

### Fixed
- **The default calendar picker names calendars**: its first row read `(Personal — personal-<id>)`, and every other row carried its slug. They now read "Personal calendar" and the calendar's name.

- **A dialog fits a phone**: the shared dialog rule held a dialog at 360 to 540 wide whatever the viewport, so at 390 the Override Field dialog ran off the right edge and its submit could not be pressed. It now stays 16px inside the viewport on each side.
- **The toast's count badge reads.** The design tokens move from 0.1.0 to 0.3.0. 0.3.0 adds `accent-contrast`, the
  token the badge asks for and nothing defined, so it painted white on the amber at 2.03:1. It is now `accent-fg`,
  at 8.59:1. 0.2.0's chrome danger and success tokens come with it; nothing existing changed.

### Removed

- **The menu-entry dialog has no template picker.** A menu entry carries no
  template any more: where a page lives picks its frame, and what kind of page
  it is picks how its content is drawn. The picker component, the theme
  template listing call it used, and the `template` field of the menu-entry
  types are gone. The theme page's own template listing is unchanged.

### Security

- **vite 8.3.4 through an override.** `@angular/build` 22.2.3, the newest, pins
  `vite` 8.3.0 exactly, which carries six dev-server advisories. An exact
  `overrides` entry in `angular/package.json` moves it to 8.3.4, and all six
  `vite` lines come off `.github/advisories.txt`. In the lockfile, only vite and
  what it needs moved: its own `rolldown`, `postcss` and `@oxc-project/types`,
  and `nanoid` 3.3.18 to 3.3.20 for that `postcss`. The production bundle is
  the same file for file; only the build stamp differs. Remove the override
  once an `@angular/build` release ships with vite 8.3.4 or later.

- **Dependencies updated to clear published advisories.** Angular moves to
  22.2.3 (framework, CLI and build), and `fabric` to 7.4.0, which clears its
  moderate advisory in the built app. The rest are build and test tooling: the
  CLI no longer brings in `@modelcontextprotocol/sdk` or `hono`, and
  `launch-editor`, `js-yaml`, `qs`, `fast-uri`, `brace-expansion` and others
  move to fixed versions. 41 advisories come off `.github/advisories.txt`.
  Three `vite` advisories stay listed with a review date: `@angular/build`
  22.2.3 pins vite 8.3.0 exactly, and the fix is in 8.3.3. The dev server is
  build tooling and never ships.

### Changed

- **A refused save opens the elevation prompt over the dialog it came from.**
  With @coolms/core-angular's matching change, a person's write refused for
  want of elevation opens the prompt above whatever they are in. An edit dialog
  stays open with its input, and the save goes through once they elevate. If
  they decline, the toast reads **Elevation required** and names the action
  ("Saving navi nodes needs an elevated session."), with an Elevate button. The
  app-level elevation spec follows the new rule; reads and background requests
  still open nothing.

### Fixed

- **Toasts, the context menu and call overlays show above an open dialog
  again.** @angular/cdk 22 opens every overlay in the browser's top layer,
  above anything a z-index can say, so a toast raised while a dialog was open
  rendered under its backdrop. That included the Elevate button on an elevation
  refusal, which could be reached only by closing the dialog and losing the
  edit. Overlays now open in the overlay container again, and the admin's
  z-index order holds. A dialog opened from another still opens above it.

### Added

- **A menu entry's template is chosen from a list.** Edit Node's template field
  is a select of the section theme's page templates, with "Default (directory
  index)" first, in place of free text with suggestions. A template saved
  earlier that the theme no longer has stays visible, marked, instead of being
  replaced. When the server refuses a template (422 on `template`), the message
  shows under the select, and every violation of a refused save goes to its own
  field.
- **The image editor remembers its tool rail's mode for each person.** Tools
  with their names, or as icons: the choice is kept in the person's
  preferences (the page state `imageEditor`), so it follows them. The admin's
  spec bridge lists the image editor's new specs.
- **Tests of a right-click on a row, through the rendered file list.** A
  right-click on a file outside the selection selects that file alone and the
  chosen action runs on it alone; on a file inside the selection, the selection
  is kept and the action runs on all of it. The `contextmenu` event is
  dispatched on the row, so the row's selection and the list's handler are
  tested together. The spec bridge lists `@coolms/ui-angular`'s new
  `datagrid-refused-list.spec.ts`.
- **Each person arranges their own dashboards, saved over the version read.**
  The catalogue's `ETag` is the version of all of the person's dashboards,
  and Save and Reset name it (`If-Match`). Changed somewhere else since, in
  another tab or on another device, the write is refused: the page says so,
  keeps the arrangement on screen, sends nothing again, and offers Reload.
  Where the installation keeps no personal layouts (`canArrange: false`),
  arranging is not offered; the page publishes `_canArrange` and
  `_changedElsewhere` to its header actions. The arranging hint says whose
  arrangement it is. A backend that still keeps one layout for everyone sends
  no `canArrange`, and is saved to as before: the `ETag` its framework adds,
  if any, goes back as `If-Match`, which that backend does not check.
- **An event is changed only from the version it was read at.** Every write of
  a calendar event -- a change, a delete, and on a recurring event an
  exception, a skip, a split or a delete of this and the following -- names
  (`If-Match`) the version of the row it changes, as the editor or the
  calendar read it: the event's own, or the series' for the series' base and
  the actions on the series. An event or series changed since is refused,
  said, and nothing is changed; Reload reads the calendar again, and the write
  is never sent again on its own. Without a version nothing is sent. Needs the
  backend that answers each event's `version` and `seriesVersion`, and
  `@coolms/ui-angular` 2.0.0-alpha.4 or later for the Reload button.
- **The admin names itself on its API calls.** Every call under `/api/`
  carries `X-CoolMS-Client: com.coolms.admin/<version>`, the header the apps
  send, so the backend's per-client daily counts show the admin and its
  version. The version is read from `theme.yaml` into a generated, untracked
  file on `prebuild`, `pretest` and `prestart` (`scripts/stamp-client.mjs`).

- **A page or file opened for editing is saved only over the version it was
  opened at.** The page editor's body save and the file editors name the
  version they read (`If-Match`); a page or file changed or deleted meanwhile is
  said, and nothing is written over it. `provideVfsNodeWatch()` hands the
  editors the folder's live events, so a change made elsewhere is said at once;
  one folder channel serves every watcher of it and is left with the last.
  Needs `@coolms/ui-angular` with `VFS_NODE_WATCH`.
- **No shortcut of a view fires while a surface is open over it.** The file
  manager, the media library, the decision and state-machine designers, the
  BPMN canvas and the shell take their keys through the keyboard scope: while
  an editor, a viewer, a dialog or a menu is open over the file manager,
  Delete, Backspace, F2, Escape and Ctrl+A/C/V/X reach nothing beneath it. The
  file manager's keys follow keyboard focus, not the pointer, and a press
  anywhere in it puts the keyboard there. The call screen is a card in a
  corner and takes no keys from the page. Needs `@coolms/ui-angular`
  2.0.0-alpha.4 and `@coolms/designer` with the keyboard controller's key
  source.
- **Contacts, Users, Leads and Call history read their rows from where the
  server says they come from.** Each grid's definition now declares its list
  action, and the four pages read the rows from that action's operation
  instead of a route of their own; their two page-only list methods are gone.
  A list the person may read only once elevated shows the elevation notice; a
  list they may not read says so, instead of an empty grid. Leads still sends
  its tab as the operation's `status` scope. Needs `@coolms/ui-angular` with
  declared rows.
- **The file manager draws each node action as the server answers it for the
  selection.** Every node the file manager lists carries what chmod, chown,
  delete, rename and hide come to for the signed-in person on it -- `allowed`,
  `elevate` or `denied` -- and the toolbar and both right-click menus draw the
  least answer across what they act on: `denied` disabled, `elevate` with a
  lock. Choosing a locked action asks for elevation and runs it on the grant
  (or at once when the session is elevated already); cancelled, nothing runs.
  The Delete key follows the Delete button's answer. The server's refusal
  stays the last word, and the listing is read again on every change of
  elevation, as before. Needs `@coolms/ui-angular` with capability state on
  navi nodes.

- **The menu shows sections that need an elevated session, with a lock.** A
  section the server answers `elevate` for a member of admin is shown with a
  lock instead of hidden. A click asks for elevation and then opens the section
  in place, without a reload. The menu is asked again on every change of
  elevation, so the locks follow a grant, a drop or an expiry.
- The top-bar tiles follow the same answer: a locked tile shows a lock and asks
  for elevation before it opens. It starts no polling and no subscription until
  the grant.
- The account menu offers **Elevate session** to an account the server says may
  elevate, while the session is not elevated. While elevated it says
  **Elevated until HH:MM** with **End elevation**.

These need a server that answers `access` on the navigation and `mayElevate` on
the elevation state; against one that does not, the admin behaves as before.

- A console panel's top-bar toggle and its keyboard shortcut follow the menu
  item that opens the panel. Without such an item the toggle is hidden and the
  shortcut does nothing; where the item is locked, the toggle shows a lock and
  asks for elevation first. The terminal's `>_` and Ctrl+` follow the
  Terminal item.

### Changed

- **The designers read their text from the platform's catalogues most
  specific first, ending at the designer's own.** The person's locale as the
  platform resolved it, its parent (`uk-UA` -> `uk`), then the platform
  default -- each `GET /api/v1/i18n/catalogues/workflow:<locale>` -- and last
  the base catalogue `@coolms/designer` bundles. Nothing in the admin names a
  language any more; the base language's own server catalogue is read too, so
  an operator's override of it counts. A catalogue that cannot be read is
  skipped. Needs `@coolms/designer` with keys-only translate calls; the admin's
  tsconfig resolves JSON modules for its bundled catalogue.
- **A mailbox's settings are a page of sections; the wizard only adds a
  mailbox.** The rail's Settings opens `/email/mailboxes/:id/settings`:
  - General: name and address.
  - Connection: servers, sign-in, sync, and a connection test.
  - Rules: what arriving mail starts -- a first-contact email starts a
    workflow, as a rule's action.
  - Access, for a shared mailbox.
  - Delete this mailbox, last: its question names what goes (CoolMS's
    copies of the mail, the mailbox's rules, its settings) and says the
    account at the mail provider is not touched.

  Each section is saved on its own, naming the version of the settings it
  was read at (`If-Match`), and sends only what the person changed.
  Settings changed since are refused and Reload is offered; a read
  without a version saves nothing. What the caller may change is the
  server's capability answer: someone who may only read the settings --
  a delegate, read only or read and send -- sees them read-only, and is
  told so. The wizard's edit mode, and its update that named no version,
  are removed.

  The connection test signs in with what is typed, saves nothing, and says
  each protocol's outcome in the server's fixed sentence; too many tests
  say when to try again. An owner who is not an administrator signs in as
  the mailbox's address, so the sign-in names are shown, not edited. Past
  mail to fetch is a choice: the installation's default, none, the last
  months as set, or all of it. Needs the backend's mailbox contract
  (version, access, backfill depth, the test).
- **The terminal asks for elevation only for a line that begins with `sudo`.**
  A `sudo` line refused for want of an elevated session asks for the password
  in the terminal itself, `[sudo] password for <account>:`, and asks for the
  code from the authenticator when one is required. Nothing typed there is
  shown, not even a mask, and nothing is kept in the history. Three wrong
  answers end it, and Ctrl+C cancels it. On a grant the line is sent once more.
  It is the same elevation as the account menu's, with the same lifetime.
- Any other line refused for want of an elevated session is shown as refused,
  with the way to run it (`use sudo <line>`). The terminal no longer opens the
  elevation dialog by itself.
- Tab completion marks `[sudo]` on a verb the server says runs only through
  sudo for this person, as `help` does. A server that says nothing marks
  nothing.

### Fixed

- **A refused or failed dashboard save is said on an empty dashboard too.** The
  notice that the dashboards changed elsewhere, with Reload, and the save's error
  sat in the part of the page that draws cards, so a person offered no widget
  saw neither. They are now drawn whatever the page shows. The empty dashboard
  says "No dashboard widgets are offered to you.": the catalogue is the
  person's own.

- **The designer saves a draft only over the version it was read at.** All
  four pages send the version their draft was read at with every save
  (`If-Match`; `If-None-Match: *` when there was no draft yet, so the save
  only creates one). A draft saved by someone else since (412) or deleted
  (404) is said above the canvas; the edits stay, and Save and Deploy refuse
  until Reload. Before, the later of two saves silently replaced the earlier
  one.
- **The landing-block editor saves the sections as stored.** It edits
  `storedBlocks` rather than the render view, so a block of a type it does
  not know and keys it does not edit go back untouched, and live data is not
  stored. Every save names the version read; a refused save is said, and
  none follows until a reload. Before, a save deleted what the render view
  hid.
- **The page editor never saves over a read that has not ended or ended
  part-way.** These cases lost stored content:
  - While a body is being read, no editor is shown, and an edit made to a
    body not yet read is not taken. Before, the editor mounted empty during
    the read and took edits. The stored body then arrived without replacing
    them, and Save wrote them over it with the version just read.
  - A body answer without its `content` is unread, not empty, and its
    version is not kept.
  - An SEO field the person never saw is not written. Before, a title
    edited before the SEO field list arrived cached an empty SEO map, and
    Save sent null for every declared field, removing their stored values.
- **The designer never saves over a draft it could not read.** This covers
  all four of its pages: workflow, decision table, state machine and
  decision requirements. A draft whose read failed or whose body did not
  parse now shows no canvas, and Save and Deploy refuse; the banner's Retry
  reads again. So does a decision without a table, in the table page. A
  new decision (no draft yet) still opens blank. Before, a blank, editable
  canvas was shown with Save on, and Save wrote the blank over the stored
  draft. In the requirements diagram, which writes the whole decision
  file, that would have replaced its tables too.
- **The calendar's events carry their classes again.** FullCalendar 7 takes an
  event's classes as `className`, one string; the card still set v6's
  `classNames`, which 7 keeps as an extended prop and never draws. So no event
  carried its type, and the card's own styles for them were dead: the repeat
  mark on a recurring event, the line-through of a cancelled one, the italic of
  a tentative one, and the holiday backgrounds' text. A spec draws the card's
  events with the admin's FullCalendar and reads the classes off the page.
- **A form's radios and checkboxes are drawn as the admin draws them.** Three
  forms styled every `input` as a text field, with a width, padding, a border,
  a radius and a background, and that rule reached their radios and
  checkboxes as well:
  - The recurrence form's "Ends: Never / On / After" and monthly radios showed
    as rounded squares, which read as checkboxes.
  - The holiday rule form's checkbox was 2px wide.
  - The schedule page's "Enabled" checkbox was padded like a text field.

  Each of those rules now names text fields only.
- **The actions on a series work from an edited occurrence, and at the right
  slot.** "Only this", "this and following" and "all events" -- from the
  calendar's menu, a drag, a resize or the editor -- on an occurrence that was
  edited before went to its exception, which the server refuses; they now
  address the series it belongs to, at the slot it replaced, naming the
  series' version. A plain occurrence that a non-working-day rule moved is
  acted on at its rule's slot, not at the day it moved to. "All events" from
  an edited occurrence deletes the series, not only that occurrence. Uses the
  `recurrenceInstant` the backend answers on each occurrence; a backend that
  answers none is sent the occurrence's start, as before.
- **"All events" by a drag moves the whole series, and drops nothing.**
  Dragging an occurrence with "All events" wrote that occurrence's new times
  onto the series itself: dragging the 5th occurrence of a daily series by two
  days made the series start on the 5th day, and the first four occurrences
  were gone. Now the series is read and moved by the same difference -- days
  and time of day, on the series' own wall clock, so a 09:00 series stays at
  09:00 across a daylight-saving change -- and saved naming the version of
  that read. A resize with "All events" makes every occurrence as much longer
  or shorter. Changing all events between all-day and timed is left to the
  series' editor.
  The rule's own dates move in the same write: UNTIL, the skipped dates
  (EXDATE) and the added ones (RDATE), so a skipped 09:00 occurrence moved to
  10:00 stays skipped. So do the days the rule picks: weekly on Monday moved
  by a day repeats on Tuesday, and a day of the month moves within the month.
  A move that no rule can give exactly is refused, with the reason, and
  nothing is changed: for example "the 2nd Monday" moved by a day, or "the
  30th" moved into another month. Moving only the time of day is always
  possible. Occurrences edited one by one move with the series: the
  server moves them. When the moved series would have no slot for some of
  them, or some skipped dates would skip nothing, nothing is changed and
  the person is asked. The question names those occurrences by title and
  by the date the calendar shows them on, in the person's date format.
  "Move and remove them" makes the move and removes them; otherwise
  the series stays as it is. Needs the backend that moves a series'
  edited occurrences and answers 409
  `/errors/series-change-leaves-occurrences` for the rest.
- **"Read without a version" is said as such.** An event write not sent for
  want of a version now says the event was read without one, instead of
  "changed since you opened it".
- **A media asset edited in the image editor is never replaced over a newer
  one.** The editor read the asset's pixels from its public URL and replaced
  it with no version, so an asset replaced meanwhile was overwritten silently.
  The editor now reads the asset's bytes and their version from one
  authenticated read and names that version when it replaces; an asset changed
  or deleted meanwhile is refused and the edits can go to a new image.
- **A page body that could not be read is never written.** When the page
  editor's read of a body failed, it showed an empty body and treated it as
  read, and the next save of a title or SEO field wrote that empty body over
  the stored one; Publish and Submit for review wrote the body even before
  its read answered. A failed read is now shown as such, with a way to read
  it again; no press writes a body that was not read; and the page service
  sends no body it holds no version of.
- **A selected file follows the listing when it is read again.** The listing is
  read again whenever elevation is granted, ended or expires, but the selection
  kept the file objects from before, and the bar and the menus read those: after
  an elevation ended, a still-selected file's Delete stayed unlocked until it was
  clicked again. The selection now takes the fresh objects, by id, and drops a
  file the listing no longer holds.

- **A right-click inside a multi-selection acts on the whole selection.** It
  took the clicked file's answer, and Delete, Cut and Copy acted on that file
  alone. The menu now takes the selection's least answer -- any file denied:
  greyed out; any needing elevation and none denied: locked -- and runs Delete,
  Cut and Copy on every selected file, as the toolbar does. A greyed-out action
  in the bar and the menus says how many of the selection refuse it ("not
  allowed for 2 of 5 selected items").

- The terminal takes every printable character typed into its line or into a
  `sudo` prompt. Before, it dropped a character outside the basic plane (an
  emoji), a composed one, and any typed with AltGr (`@`, `€` or `{` on many
  layouts), so a password holding one could never be entered. Backspace erases
  one whole character. A password can be pasted into an open `sudo` prompt,
  unseen like a typed one; the shell's line still takes keys only.
- A locked menu item that opens something other than a page, such as the
  **Terminal**, now asks for elevation like any other locked item. Before, it
  showed the lock, but a click opened the terminal without asking.

- **In chat Enter is a new line, and Ctrl+Enter (Cmd+Enter on a Mac) sends**: in a conversation, a thread, the quick panel
  and the agents' chat; Send names its key under the pointer. The thread's and the panel's fields grow with their lines.

- **The chat's Settings action opens the chat's own settings**, where the server declares it.

- **Every kind of file has its icon in Documents and the media library**: presentations, archives, audio, video, mail and templates stood there
  without one, since the server's icon names were taken for Bootstrap's. A name not known here is the plain file.

## 2.0.0-alpha6 - 2026-10-07

### Deprecated
- `theme.yaml` still declares its host contract under the deprecated name,
  `contracts: { console: "1.0" }`. coolms/core reads `console` as an alias of
  `admin` (and `desk` of `workspace`), so the theme matches modules written
  either way. The declaration moves to `admin` before the aliases are removed.

### Changed

- The design tokens come from their own package, `coolms/design-tokens`, at v0.1.0. `angular/src/tokens.generated.scss` is a copy of its `dist/coolms-tokens.scss`, pinned by `design-tokens.lock.json`; the CI checks the copy against the lock, and the lock against the package. The token source, its generator and the app's module move out of this repository. Every value is unchanged: the copy differs from the file generated before only in its header line.

### Security

- A call's relay credentials are asked for that call: the media plane reads
  `GET /rtc/calls/{id}/ice-servers`, which the server answers for the call's
  participants only, instead of the per-account `GET /rtc/ice-servers`, which
  handed a TURN credential to any signed-in account. Needs a server that
  serves the per-call route (available since 2026-09-29); if it cannot be read the
  call still falls back to public STUN, as before.

### Fixed

- In a call where both sides offered at once, the side that kept its own offer
  no longer replays the ignored offer's ICE candidates once the answer is in.
  The other side rolls that offer back and answers with ICE credentials of its
  own (measured in Chrome 150), so those candidates could never be used. Chrome
  took them in without a word; the WebRTC specification has `addIceCandidate`
  reject a candidate whose username fragment no applied description carries,
  which the call would log as a failure. They are dropped, held or not, told by
  the ICE username fragment they carry.
  The answer's own candidates are still held when they arrive before it, even
  while the offer before it is being ignored. A candidate that names no ICE
  session is dropped if it arrives while a colliding offer is ignored and
  nothing is applied yet, as perfect negotiation does.
- A call that rang before the admin's incoming-call subscription was confirmed
  still rings. That channel keeps no history, so a ring published between the
  subscribe and the server's confirmation reached nobody, and the call was
  never shown. Now each confirmation, reconnects included, reads
  `GET /rtc/ringing` (the calls ringing this user now, each with its version)
  and raises a listed call as its ring would have. The version rule applies:
  a call already in view takes the record only if it is not older, and a call
  this admin has seen end is not brought back by a read that returns after it
  ended. Needs a server that serves `GET /rtc/ringing` (available since 2026-09-30).
- The admin subscribes to its incoming-call channel (`rtc.user.<id>`) when both
  the signed-in user is known and the realtime connection is up, and again
  after every reconnect. It was subscribed on the user alone, in one pipe: a
  subscribe begun before the connection was up, or lost with it, was never
  made again, and a single failed one ended the ring for the rest of the
  session -- an admin that could be called but never rang. A failed subscribe
  now ends only itself. The connection is asked for as soon as the user is
  known, and asked again with a doubling wait (1 s up to 30 s) while an
  attempt fails.
- A caller learns its call connected even when the answer lands while it is still
  subscribing to the call's channel. The channel keeps no history, so a
  `call.state connected` published before the caller's subscription became active
  never arrived, and the caller never started its media (1 of 60 automated call
  runs, 2026-09-27). The client now reads the call each time its subscription to
  the call becomes active, and every change after that arrives on the channel.
  That read can return after the channel has moved on, so it is ordered by the
  call state's `version`, which the call record and every `call.state` carry: the
  client keeps the highest version it has seen and applies a record or an event
  only when its version is not lower. A read taken before a hang-up no longer
  brings the ended call back. A server that sends no version is applied as it
  arrives.
- A call keeps the ICE candidates that arrive before the peer's description:
  they are held and applied as soon as the description is set, instead of being
  refused by the browser ("The remote description was null") and lost. With one
  network interface -- a container, a phone -- a lost candidate could be the
  only path, and the call never connected.
- A call keeps every signal that arrives before its media has started -- the
  peer's offer, its answer, its ICE candidates -- and applies them, in order,
  once the media is ready. The callee reads the call before it starts its
  media, and a caller whose offer came during that read lost it: nothing
  answered, both sides waited with their own offer and the call never
  connected. It is the ICE-candidate loss above, one step earlier. A signal
  that comes while the held ones are being applied waits behind them, so the
  order holds to the last. Signals for another call are not applied; at most
  200 are held, and a signal refused at that limit is logged, once per call.

### Added
- A capped completion says how many it is a part of. A directory here can
  hold eighteen hundred children, and printing them all inline is a wall
  rather than a listing, so the server answers with the first hundred and the
  count; the terminal prints `100 of 1878; 1778 more not shown -- type more to
  narrow` under the list. A hundred shown without a word would read as the
  whole set. An answer that was not capped looks exactly as it did.
- Tab completion sends the shell's PLACE with the line. A path argument is
  completed against the working directory, and the working directory is
  client-held state, so `cwd` and `home` now travel with the completion
  request exactly as they already travel with a run. Without them the server
  answered about the root from wherever the person stood, which is why
  `cat the<TAB>` in a subdirectory offered nothing at all.
- The theme implements `console@1` (the platform rule: hosts implement contracts, modules offer entries): `theme.yaml` declares
  `contracts: { console: "1.0" }`, and the declaration has three readers from
  the day it lands -- the build (`scripts/assemble-console.mjs`, run on
  `prebuild` and `pretest`, refuses when core-angular's contract version
  differs), the installer (`coolms:theme:install` / `activate` and
  `coolms:install` refuse a module whose range this version does not meet, by
  name) and the app-config manifest (`ui.contracts`, `ui.modules`), which is
  what activates a module in the console. The assembler discovers the modules'
  entry files (`src/app/features/*/entries/console*.ts`) and generates
  `src/app/console.registry.ts` (not tracked), which `app.routes.ts` mounts
  through `consoleChildren()` and `app.config.ts` provides through
  `provideConsole()`; `npm run test:scripts` runs the assembler's own tests over
  fixture trees. With no entries yet the six compiled-in lists are unchanged.
- Declares `support` -- `issues` and `source` -- so a page imported from this
  package, and the catalogue, know where a correction is filed. Packagist filled
  the gap from GitHub when the manifest was silent; the declared field is the
  one that holds on any registry.
- `npm run lint:fallbacks` (`scripts/check-token-fallbacks.mjs`): every
  `var(--cms-x, fallback)` under `src/` is checked against `styles.scss`. It
  fails on a fallback for a token nothing defines, and on a fallback whose value
  disagrees with the token's -- colours compared as r,g,b, lengths and keywords
  as text; a fallback that is itself `var()` or that abbreviates a multi-part
  token (font stack, shadow list) is left alone. Three fallbacks reached
  `develop` in two weeks with nothing here to refuse them; the local pre-push
  hook now runs this on the tree of every commit being pushed, and refuses when
  that tree has a `styles.scss` and the script is missing.

### Changed
- The polite peer of a 1:1 call's negotiation is the server's to name (decided
  2026-09-26). The client reads `politeUserId`, from the call record and from
  every `call.state`, and hands the media plane whether it names this user; it
  no longer derives politeness from being the callee. The server names the
  callee, so nothing changes when both sides agree. What goes is the chance of
  two clients applying a rule and disagreeing once, and ending up both polite
  or both impolite. The id comparison ignores letter case; a null (a group
  call, a deleted party) is not polite.
- The Chat module's surface is called **Chat**, and its mount is `/admin/chat`:
  the page header, the top bar's tile (its tooltip, its label and the drawer it
  opens) and the drawer's "Open chat" button. `/admin/messages` redirects to it,
  query string and all, so a bookmark or a link that names the old path still
  lands on the conversation it named. "Messages" named the surface after one of
  the things it carries; the module has been `chat` since it had a name.
  Renaming only what names this module: mail messages, message lists and the
  DTOs that carry a message keep theirs.
- The selected family, by ruling and by measurement: `--cms-selected-light`
  (the wash under a selected row or tab), `--cms-selected-text` (text on that
  wash) and `--cms-selected-fg` (the foreground on the solid mark), each an
  alias of the accent's tier. `tools/selection-marks.mjs` counted 23 rules
  putting text on a selected wash and 10 on the solid mark; all moved, with
  the 21 washes that carry no text and the editor's hand-mixed tints
  (`color-mix` of the mark at 8, 14, 15, 18 and 35 per cent -- five tints of
  one colour). `lint:fallbacks`, which the pre-push hook runs on the pushed
  tree, now also refuses a tint of `--cms-selected` mixed by hand and a
  selected fill whose text names another family, per rule.
- Drop targets are interaction affordances, not selections, and all of them
  read `--cms-primary` with the `--cms-info-light` wash (the three that read
  the accent -- the documents folder, the replace-template dialog, the media
  picker's dropzone -- moved); by the same rule the kit's resize handle and
  the messages composer's grip read the primary.
- The `editor-smoke` fixture is gone: a 74-line component that exercised the
  editor bridge, mounted twice (`/editor-test` without the auth guard and
  `/admin/editor-test`), written to be removed once the page editor adopted
  the bridge, which it has. The shell's own routes are `dashboard` and
  `ui-kit`.
- `--cms-selected`, the token for "this one is selected", is defined in
  `styles.scss` as an alias of the accent, and every selection mark reads it:
  the underline under the active tab (the form builder's own tabs included),
  the border of the picked card or tile, the bar beside the current rail item
  and queue item, the current wizard step, the ring on the selected node, the
  kit's pressed `.cms-btn-active` and the sidebar's active item. The site was
  decided by meaning, not colour: of the `--cms-primary` sites, the selection
  marks moved to the token, text sitting on a selected wash moved to
  `--cms-accent-text` (the domain explorer's active rows and open branch, the
  messages toggles, which now wear the kit's pressed look), the composer's
  resize grip to `--cms-accent` as the kit's handle; links, progress bars,
  focus rings, drop targets, the "my message" bubble, attention accents, count
  badges and the Bootstrap bridge keep `--cms-primary`. Checked controls keep
  the accent. Both token checks (`lint:fallbacks`, `lint:tokens`, and the
  pre-push hook that runs the first on the pushed tree) read the new token
  through the alias: a blue fallback under it is refused with the token's
  value, a misspelling by name -- measured with both mutations before any
  site moved.
- The profile page opens a `profile.tab` slot: a module binds a component under
  `profile.tab:<settings section>` in `ComponentRegistry` (app.config.ts holds
  the bindings) and the page renders it for that section instead of the
  generic form, handing it one input, `section`. The guest owns its pane --
  load, form, footer and save. Call's "Calls" pane is the first guest, moved
  from `features/identity` to `features/call`: it loads and saves through
  `CallOverlayPreferencesService` (`refresh()`, and `save()`, new), so Identity
  imports nothing from Call. The page no longer seeds the call overlay prefs
  when it loads; the shell refreshes them at boot and the pane again when it
  opens.
- The shell's `api/api.service.ts` (2,538 lines, 128 members, reached from 33 of
  47 features) is cut along module lines: each group of methods now lives in the
  feature that owns the endpoint (`features/<feature>/<feature>-api.service.ts`
  with its DTOs in `<feature>.types.ts`), and the shell keeps a 44-line
  `ShellApiService` with login, refresh, logout, me and the manifest getter. A
  feature that calls another module's endpoint imports that module's service --
  the allowed form until the module is extracted. No endpoint or behaviour
  changes; the six core-angular types the old file re-exported are imported from
  `@coolms/core-angular` again.
- The mailbox wizard connects an OAuth account BEFORE anything is created. The last
  step of a new OAuth mailbox is "Connect with <provider>": the intended mailbox goes
  to `POST /email/mailboxes/connect`, the browser leaves for the consent screen, and
  the mailbox exists only once the server has proven the grant -- a refused or
  abandoned consent leaves nothing behind, where the previous flow committed a
  "pending" row first and the scheduler then tried to fetch it. Two rules ride
  along: an OAuth mailbox has no username fields at all (it signs in as its
  address); on the password path the username is the address for everyone, and
  only an administrator sees an alias field. The rules are pure functions
  (`mailbox-wizard.util.ts`) with their own spec.
- CDP: the subject `kind` is `anonymous | recognised | known` -- the recognised
  browser (a durable identifier issued on the `recognition` consent rung) gets
  its own badge on the subject page, and the segment editor's example
  expression selects on `subject['kind']`.

### Fixed
- A 1:1 call could stay "connecting" forever. The server relays every
  `call.signal` on `rtc.call.{id}`, which both parties subscribe to, so each
  party received its own offer, answer and candidates back, and the call
  service passed them to the media plane as the peer's. The callee is the
  polite side and never ignores an offer, so it applied its own offer as the
  remote description in every call, and every call logged "Failed to set
  remote answer sdp: Called in wrong state" from the echoed answers. Whether
  the call then connected depended on which offer the callee applied last; in
  automated call runs about half did not. A `call.signal` from the signed-in user
  is now dropped before the media plane sees it.
- A pasted or bookmarked module URL landed on the dashboard on a cold load
  (measured: `/admin/identity/users` requested no chunk of its own, the
  dashboard's instead) -- the mount's `canMatch` read the manifest while the
  initializer was still fetching it and found no module installed. The guard
  (core-angular) answers once the initializer signals ready; navigation from
  inside the app never saw it, which is why the live sweep on the day did not.
- My Profile: a tab strip wider than its column (six tabs below ~1000px) overflowed
  into the scrolling body, and clicking a half-visible tab scrolled the whole
  body sideways -- the sidebar disappeared to the left. The page now uses the
  shared `app-tab-strip`, which keeps one row and puts the tabs that do not fit
  behind a "more" menu (ui-angular, same day); the active tab is always in the
  row, underlined in the accent as before -- and so, from now on, are the tabs
  on Inbox, Leads, Newsletter, Dashboard, Analytics and Deletions, which were
  blue.
- The profile menu in the light theme: the panel inherited the top bar's light
  ink onto a white surface and could not be read. It paints the page's surface
  and ink (`--cms-surface`, `--cms-text`).
- 27 `var()` fallbacks that disagreed with their own token, in 15 files: eleven
  radii (`--cms-radius` is 6px and was written as 4px, 8px and 10px;
  `--cms-radius-sm` is 4px and was written as 6px) and sixteen colours written
  as `transparent`, `inherit` or a translucent `rgba()` under a solid token.
  None of them painted inside the admin, where the theme is always present;
  each would have painted wherever it is not. `lint:tokens` baseline 25 -> 1.

## 2.0.0-alpha5 - 2026-09-09

### Added

**`tests/` is in the package again.** It was excluded on the grounds that
percentages of a 21 MB archive are real megabytes. Re-measured: the whole of
`tests/` is one 3,581-byte file, and adding it moves the archive from 661 files
to 662 and the byte count not at all -- it fits inside tar's existing block
padding. The exception cost a reader their tests and saved nothing, so it is
withdrawn and this package follows the same rule as the rest: tests ship.

The figures in `.gitattributes` justifying the remaining exclusions were also
re-measured. They had drifted when 2.0.0-alpha4 put the built admin in the
package -- the tree roughly doubled and `angular/` stopped being the bulk of it.

### Changed

- 104 internal identifiers are out of the admin sources, and the sentences an
  earlier mechanical strip broke are repaired.
- The application's namespace is out of the last three places that named it.
- The admin asks the server which entity a filter audience is built from,
  instead of comparing against a constant compiled into the published bundle --
  which put a consuming application's class name inside an npm package.
- The space URLs are read from the manifest rather than assembled by the client
  from a URL shape the router owns.
- Three `var()` fallbacks are aligned with the tokens they fall back to.
- "Default" and "Unused" replace "Active" and "Fallback", which described a
  state the UI does not have.
- The admin shell tells crawlers not to index it.
- The shipped admin is rebuilt from the committed source, and a backtick guard
  runs before it can build.

### Removed

- `forgetLastPath` is deleted rather than wired up, and what nothing covers is
  written down instead.

## 2.0.0-alpha4 - 2026-09-04

### Added

**The built admin is in the package.** Until now installing this gave you a
bundle, a route, and nothing to serve: the artefact was gitignored, so it
was in no archive Composer could fetch, and building it needs Node and
roughly 837 MB of `node_modules` -- not something a PHP project does on
`composer install`.

21.03 MB, 650 files, under `public/browser/`. `AdminController` serves it
for every `/admin/**` path, as it always has.

!! **The cost is permanent and worth stating.** 121 bundle names are
content-hashed, so every release rewrites all of them, and git does not
forget. Reversing this later means rewriting history or living with the
objects. It was taken as the least bad of three: making the 14 `@coolms/*`
dependencies real is blocked on a package that is deliberately private and
on export subpaths that are not published, and building in CI is this same
commit made by a machine.

### Changed

**The archive stopped carrying what a PHP consumer cannot use.** The Angular
sources were 502 of 516 tracked files and 13.25 of 13.70 MB; they stay in the
repository and leave the archive. Without that, this release would have
shipped both the sources and the build.

**The vendored document fonts moved to the package that owns them.** They
now come from `coolms/document-fonts`, a new requirement, and
`AdminController` serves `assets/document-fonts/` from there. The URL is
unchanged, so nothing on the client had to learn a new one, and the
containment check that guards the build directory guards the font directory
too. The 24 files in this package had been generated output that was
committed -- byte for byte what the engine already shipped.

**The pdf.js viewer is pinned to one build.** It ships four builds each of
its viewer, worker and sandbox; nothing here selected one, so all of them
were copied. `_internalFilenameSuffix` is `.min` and the library marks it
internal, so the non-minified twins can never be fetched; and `needsES5`
wants IE11, a legacy `Edge/` agent or a browser without `ReadableStream`,
none of which is in a baseline of ES2022 with chrome 109+, firefox 140+ and
ios_saf 26.4+.

Together those are the difference between a 39.36 MB artefact and a 21.03 MB
one, and both were done BEFORE the first commit of it, because git keeps
whatever the first commit contains.

### Fixed

- `theme.yaml` described the panel as Angular 19 against a tree on 22.
## 2.0.0-alpha3 - 2026-09-03

### Fixed

**Declares `symfony/config`, without which this package cannot be loaded at
all.** The bundle class extends `Symfony\Component\HttpKernel\Bundle\Bundle`,
which extends `DependencyInjection\Kernel\AbstractBundle`, which implements
`Config\Definition\ConfigurableInterface` -- and `symfony/dependency-injection`
carries `symfony/config` in **require-dev**, not `require`. So installing
this package on its own produced:

```
Interface "Symfony\Component\Config\Definition\ConfigurableInterface" not found
```

!! **Invisible in any application that installs `symfony/framework-bundle`**,
which pulls `symfony/config` in transitively -- which is every application
this theme had ever been installed into. Found by resolving the package from
its tag into an empty tree and then checking that every `use` statement in
its own `src/` resolves against what that install produced. Installing is not
the check: 2.0.0-alpha2 installed perfectly and could not load its own bundle.

Same class of defect as `coolms/core-bundle` requiring
`symfony/translation-contracts` without `symfony/translation`: a dependency
the host application had been supplying that the manifest never declared.
## 2.0.0-alpha2 - 2026-09-03

**First published release.** Nothing before this was ever released, so there
is no earlier history to describe.

**A pre-release. It carries no compatibility promise**, which is the honest
statement of where the platform is: the shape is still moving, and a stable
tag would be a promise that cannot be kept yet.

Composer will not install it under default stability. Set

```json
"minimum-stability": "alpha",
"prefer-stable": true
```

in your root `composer.json`, then:

```
composer require coolms/theme-admin:^2.0
```

### !! Read this before installing: the built admin is NOT in this package

What you get is the Symfony side -- 4 PHP classes (bundle, extension,
controller glue), `theme.yaml`, and **500 tracked files of Angular source**
under `angular/`.

What you do not get is the admin itself. The build output lives in
`public/`, it is gitignored, and it is therefore in no archive Composer can
fetch. Installing this package gives you a registered bundle and a route
that serves nothing.

Nor can you currently build it yourself from this package alone: the Angular
app imports **14 `@coolms/*` specifiers at 475 sites across 301 files** and
declares **none** of them in any manifest -- they resolve through `tsconfig`
path mappings onto source directories that are not part of this package and
are not published anywhere a build could fetch them from.

This is a known and undecided question, not an oversight. It is published
now so that the rest of the set is installable and so the gap is visible
rather than implied.

### Version

Starts at 2.0.0: the theme requires `coolms/core` and is a lockstep member.

### Fixed

- `theme.yaml` described the panel as **Angular 19**. It has been on Angular
  22 since 2026-08-26. The manifest is read by `ThemeManifestReader` and
  surfaced in the admin, so the stale number was visible rather than inert.
  The version number is dropped from the description entirely -- a number in
  prose is a thing to get wrong again.
- `theme.yaml` carried `version: 1.0.0`, which would have disagreed with this
  package's own tag from the moment it was cut.
