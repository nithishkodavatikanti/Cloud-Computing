"""Cognito post-confirmation trigger: put every new sign-up into the ``customer`` group.

Admins are never created by self sign-up; an operator promotes a user with
``aws cognito-idp admin-add-user-to-group --group-name admin``.
"""

import os

import boto3

cognito = boto3.client("cognito-idp")
GROUP = os.environ.get("DEFAULT_GROUP", "customer")


def handler(event, _context):
    # Only for real sign-up confirmations, not for "forgot password" confirmations.
    if event.get("triggerSource") == "PostConfirmation_ConfirmSignUp":
        cognito.admin_add_user_to_group(
            UserPoolId=event["userPoolId"],
            Username=event["userName"],
            GroupName=GROUP,
        )
    return event
