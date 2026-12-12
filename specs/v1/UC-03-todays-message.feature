@UC-03 @v1
Feature: See today's message when I open the app

  @UC-03.1
  Scenario: Home shows the same message as the notification
    Given today's notification announced message A
    When I open the app
    Then the home screen shows message A

  @UC-03.2
  Scenario: Message layout
    When a message is shown
    Then I see its book, chapter, title, body paragraphs and signature

  @UC-03.6
  Scenario: The app's name stays at the top
    When any screen is shown and I scroll it to the end
    Then "My Inner Enlightenment" and the app's logo are still at the top of the screen

  @UC-03.7
  Scenario: Today's message is marked and can be found again
    Given I am viewing today's message
    Then its book line starts with "Today"
    When I tap "Another message"
    Then the message is not marked "Today" and there is a "Today's message" button
    When I tap "Today's message"
    Then today's message is shown again and the "Today's message" button is gone

  @UC-03.8
  Scenario: Opening the app does not flash a blank screen
    When I open the app
    Then I see the app's icon on the page's colour until today's message is ready

  # #190
  @UC-03.9
  Scenario: The app's name is below the status bar and the menu opens under its button
    Given a phone whose status bar is taller than usual
    When any screen is shown
    Then the app's name is fully visible, below the status bar
    And the menu opens right under the menu button

  @UC-03.10
  Scenario: The app follows the phone's dark setting
    Given the phone is set to dark
    When I open the app
    Then the screens use the dark colours of the website

  @UC-03.3
  Scenario: Notifications are off
    Given notifications are turned off
    When I open the app on a new day
    Then the home screen shows a message chosen for today
    And it stays the same for the rest of the day

  # Edge cases

  # Regression for #49: the app showed yesterday's message when resumed.
  @UC-03.4
  Scenario: App left open past midnight
    Given the app shows today's message A
    When the app is brought back to the front on the next day
    Then the home screen shows the next day's message
    And notifications are topped up for the next 14 days

  @UC-03.5
  Scenario: Message without a signature
    Given a message has no signature
    When it is shown
    Then no empty signature line is shown

  @UC-03.6
  Scenario: The epigraph is in italic
    When a message is shown
    Then its first paragraph, the Bible quote at the top, is in italic
    And the footer names fonteviva.org once, in the disclaimer, as a link to the same message there
